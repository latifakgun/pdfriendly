"""
PDFriendly — Belge İmzalama ve Düzenleme Masaüstü Uygulaması
Backend: FastAPI + PyMuPDF + docx2pdf + Kalıcı İmza Depolama
"""

import os
import uuid
import json
import shutil
import tempfile
import base64
import io

from fastapi import FastAPI, UploadFile, File, HTTPException
from fastapi.staticfiles import StaticFiles
from fastapi.responses import FileResponse, HTMLResponse
from pydantic import BaseModel
from typing import List, Optional

import fitz  # PyMuPDF

# ---------------------------------------------------------------------------
# App & Config
# ---------------------------------------------------------------------------
app = FastAPI(title="PDFriendly - Belge İmzalama")

TEMP_DIR = os.path.join(tempfile.gettempdir(), "pdfriendly_temp")
os.makedirs(TEMP_DIR, exist_ok=True)

# Persistent data directory for signatures
DATA_DIR = os.path.join(os.path.expanduser("~"), ".pdfriendly")
os.makedirs(DATA_DIR, exist_ok=True)
SIGNATURES_FILE = os.path.join(DATA_DIR, "signatures.json")
RECENT_FILES_FILE = os.path.join(DATA_DIR, "recent_files.json")


def _load_signatures() -> list:
    """Load signatures from JSON file."""
    if not os.path.exists(SIGNATURES_FILE):
        return []
    try:
        with open(SIGNATURES_FILE, "r", encoding="utf-8") as f:
            return json.load(f)
    except (json.JSONDecodeError, IOError):
        return []


def _save_signatures(signatures: list):
    """Save signatures to JSON file."""
    with open(SIGNATURES_FILE, "w", encoding="utf-8") as f:
        json.dump(signatures, f, ensure_ascii=False, indent=2)


def _load_recent_files() -> list:
    """Load recent files from JSON file."""
    if not os.path.exists(RECENT_FILES_FILE):
        return []
    try:
        with open(RECENT_FILES_FILE, "r", encoding="utf-8") as f:
            return json.load(f)
    except (json.JSONDecodeError, IOError):
        return []


def _save_recent_files(files: list):
    """Save recent files to JSON file."""
    with open(RECENT_FILES_FILE, "w", encoding="utf-8") as f:
        json.dump(files, f, ensure_ascii=False, indent=2)


def _add_recent_file(filename: str, file_id: str, page_count: int):
    """Add or update a recent file entry."""
    from datetime import datetime
    files = _load_recent_files()
    # Update existing entry with same file_id, or add new
    files = [f for f in files if f.get("file_id") != file_id]
    files.insert(0, {
        "id": str(uuid.uuid4()),
        "filename": filename,
        "file_id": file_id,
        "page_count": page_count,
        "saved_at": datetime.now().isoformat(),
    })
    # Keep max 50 recent files
    files = files[:50]
    _save_recent_files(files)


# ---------------------------------------------------------------------------
# Models
# ---------------------------------------------------------------------------
class AnnotationItem(BaseModel):
    type: str  # "image", "text", "rect", "line", "arrow"
    page: int
    x: Optional[float] = 0
    y: Optional[float] = 0
    width: Optional[float] = 0
    height: Optional[float] = 0
    imageData: Optional[str] = None  # base64 PNG data
    text: Optional[str] = None
    fontSize: Optional[float] = 14
    fontWeight: Optional[str] = "normal"
    color: Optional[str] = "#000000"
    # New fields for shapes
    fill: Optional[str] = None
    stroke: Optional[str] = None
    strokeWidth: Optional[float] = None
    subtype: Optional[str] = None  # 'highlight','redact','rectangle','strikethrough','underline','arrow'
    x1: Optional[float] = None
    y1: Optional[float] = None
    x2: Optional[float] = None
    y2: Optional[float] = None


class ExportRequest(BaseModel):
    file_id: str
    annotations: List[AnnotationItem]
    original_extension: Optional[str] = ".pdf"
    filename: Optional[str] = "belge.pdf"


class SignatureCreate(BaseModel):
    name: str
    imageData: str  # base64 PNG data URL


class RotatePageRequest(BaseModel):
    file_id: str
    page: int  # 0-indexed
    degrees: int = 90


class DeletePageRequest(BaseModel):
    file_id: str
    page: int  # 0-indexed


# ---------------------------------------------------------------------------
# Helpers
# ---------------------------------------------------------------------------
def get_pdf_path(file_id: str) -> str:
    path = os.path.join(TEMP_DIR, f"{file_id}.pdf")
    if not os.path.exists(path):
        raise HTTPException(status_code=404, detail="Dosya bulunamadı")
    return path


def convert_docx_to_pdf(docx_path: str, pdf_path: str):
    """Convert DOCX to PDF using docx2pdf (requires MS Word on Windows)."""
    try:
        from docx2pdf import convert
        convert(docx_path, pdf_path)
    except ImportError:
        raise HTTPException(
            status_code=500,
            detail="docx2pdf yüklü değil. 'pip install docx2pdf' komutunu çalıştırın.",
        )
    except Exception as e:
        raise HTTPException(
            status_code=500,
            detail=f"DOCX → PDF dönüşümü başarısız: {str(e)}. Microsoft Word yüklü olduğundan emin olun.",
        )


def hex_to_rgb(hex_color: str):
    """Convert #RRGGBB to (r/255, g/255, b/255)."""
    hex_color = hex_color.lstrip("#")
    if len(hex_color) != 6:
        return (0, 0, 0)
    r, g, b = int(hex_color[0:2], 16), int(hex_color[2:4], 16), int(hex_color[4:6], 16)
    return (r / 255, g / 255, b / 255)


# ---------------------------------------------------------------------------
# Routes — File Upload & PDF
# ---------------------------------------------------------------------------

@app.post("/api/upload")
async def upload_file(file: UploadFile = File(...)):
    """Upload a PDF or DOCX file. Returns file_id and page_count."""
    if not file.filename:
        raise HTTPException(status_code=400, detail="Dosya adı boş")

    ext = os.path.splitext(file.filename)[1].lower()
    if ext not in (".pdf", ".docx"):
        raise HTTPException(status_code=400, detail="Yalnızca PDF ve DOCX dosyaları desteklenir")

    file_id = str(uuid.uuid4())
    content = await file.read()

    if ext == ".pdf":
        pdf_path = os.path.join(TEMP_DIR, f"{file_id}.pdf")
        with open(pdf_path, "wb") as f:
            f.write(content)
    else:
        docx_path = os.path.join(TEMP_DIR, f"{file_id}.docx")
        pdf_path = os.path.join(TEMP_DIR, f"{file_id}.pdf")
        with open(docx_path, "wb") as f:
            f.write(content)
        convert_docx_to_pdf(docx_path, pdf_path)
        try:
            os.remove(docx_path)
        except OSError:
            pass

    doc = fitz.open(pdf_path)
    page_count = doc.page_count
    doc.close()

    return {
        "file_id": file_id,
        "page_count": page_count,
        "filename": file.filename,
        "original_extension": ext,
    }


@app.get("/api/pdf/{file_id}")
async def get_pdf(file_id: str):
    """Serve the uploaded/converted PDF."""
    pdf_path = get_pdf_path(file_id)
    return FileResponse(pdf_path, media_type="application/pdf")


@app.post("/api/export")
async def export_pdf(req: ExportRequest):
    """Flatten annotations onto the PDF and return the result."""
    pdf_path = get_pdf_path(req.file_id)
    doc = fitz.open(pdf_path)

    for ann in req.annotations:
        if ann.page < 0 or ann.page >= doc.page_count:
            continue

        page = doc[ann.page]
        page_rect = page.rect
        pdf_width = page_rect.width
        pdf_height = page_rect.height

        x = ann.x * pdf_width
        y = ann.y * pdf_height
        w = ann.width * pdf_width
        h = ann.height * pdf_height

        if ann.type == "image" and ann.imageData:
            try:
                img_data = base64.b64decode(ann.imageData)
                img_rect = fitz.Rect(x, y, x + w, y + h)
                page.insert_image(img_rect, stream=img_data)
            except Exception:
                pass

        elif ann.type == "text" and ann.text:
            font_size = ann.fontSize or 14
            color = hex_to_rgb(ann.color or "#000000")
            is_bold = ann.fontWeight == "bold"

            fontname = "helv"
            if is_bold:
                fontname = "hebo"

            text_point = fitz.Point(x, y + font_size)
            try:
                page.insert_text(
                    text_point,
                    ann.text,
                    fontsize=font_size,
                    fontname=fontname,
                    color=color,
                )
            except Exception:
                pass

        elif ann.type == "rect" and ann.subtype:
            try:
                rect = fitz.Rect(x, y, x + w, y + h)
                shape = page.new_shape()
                fill_color = None
                stroke_color = None
                sw = ann.strokeWidth or 0

                if ann.subtype in ("highlight", "redact"):
                    fill_opacity = 1.0
                    # Parse rgba fill to RGB and extract alpha
                    if ann.fill and ann.fill.startswith("rgba"):
                        parts = ann.fill.replace("rgba(", "").replace(")", "").replace(" ", "").split(",")
                        if len(parts) >= 3:
                            fill_color = (float(parts[0])/255, float(parts[1])/255, float(parts[2])/255)
                        if len(parts) >= 4:
                            fill_opacity = float(parts[3])
                    elif ann.fill and ann.fill.startswith("#"):
                        fill_color = hex_to_rgb(ann.fill)
                    elif ann.subtype == "redact":
                        fill_color = (0, 0, 0)
                    
                    shape.draw_rect(rect)
                    shape.finish(fill=fill_color, color=stroke_color, width=0, fill_opacity=fill_opacity)
                elif ann.subtype == "rectangle":
                    stroke_color = hex_to_rgb(ann.stroke or "#E53935")
                    shape.draw_rect(rect)
                    shape.finish(fill=None, color=stroke_color, width=sw or 1.5)
                shape.commit()
            except Exception:
                pass

        elif ann.type == "line" and ann.subtype:
            try:
                lx1 = (ann.x1 or 0) * pdf_width
                ly1 = (ann.y1 or 0) * pdf_height
                lx2 = (ann.x2 or 0) * pdf_width
                ly2 = (ann.y2 or 0) * pdf_height
                stroke_color = hex_to_rgb(ann.stroke or "#000000")
                sw = ann.strokeWidth or 1.5
                shape = page.new_shape()
                shape.draw_line(fitz.Point(lx1, ly1), fitz.Point(lx2, ly2))
                shape.finish(color=stroke_color, width=sw)
                shape.commit()
            except Exception:
                pass

        elif ann.type == "arrow":
            try:
                rect = fitz.Rect(x, y, x + w, y + h)
                stroke_color = hex_to_rgb(ann.stroke or "#E53935")
                sw = ann.strokeWidth or 1.5
                shape = page.new_shape()
                # Draw line from left-center to right-center (approximate)
                p1 = fitz.Point(rect.x0, (rect.y0 + rect.y1) / 2)
                p2 = fitz.Point(rect.x1, (rect.y0 + rect.y1) / 2)
                shape.draw_line(p1, p2)
                # Simple arrowhead
                head_len = min(10, w / 3)
                shape.draw_line(p2, fitz.Point(p2.x - head_len, p2.y - head_len / 2))
                shape.draw_line(p2, fitz.Point(p2.x - head_len, p2.y + head_len / 2))
                shape.finish(color=stroke_color, width=sw)
                shape.commit()
            except Exception:
                pass

    export_id = str(uuid.uuid4())
    export_path = os.path.join(TEMP_DIR, f"{export_id}_export.pdf")
    doc.save(export_path)
    doc.close()

    # Copy exported PDF back as the file_id so it can be re-opened
    new_file_id = str(uuid.uuid4())
    new_pdf_path = os.path.join(TEMP_DIR, f"{new_file_id}.pdf")
    shutil.copy2(export_path, new_pdf_path)

    # Count pages for recent entry
    try:
        rdoc = fitz.open(new_pdf_path)
        pc = rdoc.page_count
        rdoc.close()
    except Exception:
        pc = 1

    # Record in recent files
    _add_recent_file(
        filename=req.filename or "belge.pdf",
        file_id=new_file_id,
        page_count=pc,
    )

    return {"export_id": export_id, "file_id": new_file_id}


@app.get("/api/download/{export_id}")
async def download_exported(export_id: str):
    """Download an exported PDF — triggers native Save As dialog."""
    export_path = os.path.join(TEMP_DIR, f"{export_id}_export.pdf")
    if not os.path.exists(export_path):
        raise HTTPException(status_code=404, detail="Dosya bulunamadı")
    return FileResponse(
        export_path,
        media_type="application/pdf",
        filename="imzalanmis_belge.pdf",
        headers={"Content-Disposition": "attachment; filename=imzalanmis_belge.pdf"},
    )


# ---------------------------------------------------------------------------
# Routes — Recent Files
# ---------------------------------------------------------------------------

@app.get("/api/recent-files")
async def list_recent_files():
    """Return recent files sorted by newest first."""
    return _load_recent_files()


@app.delete("/api/recent-files/{file_id}")
async def delete_recent_file(file_id: str):
    """Delete a recent file entry."""
    files = _load_recent_files()
    files = [f for f in files if f.get("id") != file_id]
    _save_recent_files(files)
    return {"status": "ok"}


# ---------------------------------------------------------------------------
# Routes — Page Management
# ---------------------------------------------------------------------------

@app.post("/api/rotate-page")
async def rotate_page(req: RotatePageRequest):
    """Rotate a page by the given degrees (default 90 clockwise)."""
    pdf_path = get_pdf_path(req.file_id)
    if not os.path.exists(pdf_path):
        raise HTTPException(status_code=404, detail="Dosya bulunamadı")
    
    doc = None
    try:
        doc = fitz.open(pdf_path)
        if req.page < 0 or req.page >= doc.page_count:
            raise HTTPException(status_code=400, detail="Geçersiz sayfa numarası")
        page = doc[req.page]
        current_rotation = page.rotation
        page.set_rotation((current_rotation + req.degrees) % 360)
        doc.saveIncr()
        return {"status": "ok"}
    except Exception as e:
        raise HTTPException(status_code=500, detail=str(e))
    finally:
        if doc:
            doc.close()


@app.post("/api/delete-page")
async def delete_page_endpoint(req: DeletePageRequest):
    """Delete a page from the PDF."""
    pdf_path = get_pdf_path(req.file_id)
    if not os.path.exists(pdf_path):
        raise HTTPException(status_code=404, detail="Dosya bulunamadı")

    doc = None
    try:
        doc = fitz.open(pdf_path)
        if doc.page_count <= 1:
            raise HTTPException(status_code=400, detail="Son sayfa silinemez")
        if req.page < 0 or req.page >= doc.page_count:
            raise HTTPException(status_code=400, detail="Geçersiz sayfa numarası")
        
        doc.delete_page(req.page)
        # We must save to a new file or use saveIncr if we don't want to break the handle
        # But for delete_page, saveIncr is not always supported.
        # So we save to a temporary file and replace
        temp_path = pdf_path + ".tmp"
        doc.save(temp_path, garbage=4, deflate=True)
        doc.close()
        doc = None
        
        os.remove(pdf_path)
        os.rename(temp_path, pdf_path)
        
        return {"status": "ok", "page_count": fitz.open(pdf_path).page_count}
    except Exception as e:
        if os.path.exists(pdf_path + ".tmp"):
             try: os.remove(pdf_path + ".tmp")
             except: pass
        raise HTTPException(status_code=500, detail=str(e))
    finally:
        if doc:
            doc.close()


# ---------------------------------------------------------------------------
# Routes — Persistent Signatures
# ---------------------------------------------------------------------------

@app.get("/api/signatures")
async def list_signatures():
    """Return all saved signatures."""
    return _load_signatures()


@app.post("/api/signatures")
async def save_signature(sig: SignatureCreate):
    """Save a new signature to persistent storage."""
    signatures = _load_signatures()
    new_sig = {
        "id": str(uuid.uuid4()),
        "name": sig.name,
        "imageData": sig.imageData,
    }
    signatures.append(new_sig)
    _save_signatures(signatures)
    return new_sig


@app.delete("/api/signatures/{sig_id}")
async def delete_signature(sig_id: str):
    """Delete a signature by ID."""
    signatures = _load_signatures()
    signatures = [s for s in signatures if s["id"] != sig_id]
    _save_signatures(signatures)
    return {"status": "ok"}


# ---------------------------------------------------------------------------
# Serve Frontend
# ---------------------------------------------------------------------------
STATIC_DIR = os.path.join(os.path.dirname(os.path.abspath(__file__)), "static")

@app.get("/")
async def serve_index():
    index_path = os.path.join(STATIC_DIR, "index.html")
    return HTMLResponse(open(index_path, "r", encoding="utf-8").read())

app.mount("/static", StaticFiles(directory=STATIC_DIR), name="static")

# ---------------------------------------------------------------------------
# Startup
# ---------------------------------------------------------------------------
if __name__ == "__main__":
    import uvicorn
    print("\n  🚀  PDFriendly başlatılıyor → http://localhost:8000\n")
    uvicorn.run(app, host="0.0.0.0", port=8000)
