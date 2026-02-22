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


# ---------------------------------------------------------------------------
# Models
# ---------------------------------------------------------------------------
class AnnotationItem(BaseModel):
    type: str  # "image" or "text"
    page: int
    x: float
    y: float
    width: float
    height: float
    imageData: Optional[str] = None  # base64 PNG data
    text: Optional[str] = None
    fontSize: Optional[float] = 14
    fontWeight: Optional[str] = "normal"
    color: Optional[str] = "#000000"


class ExportRequest(BaseModel):
    file_id: str
    annotations: List[AnnotationItem]
    original_extension: Optional[str] = ".pdf"


class SignatureCreate(BaseModel):
    name: str
    imageData: str  # base64 PNG data URL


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

    export_id = str(uuid.uuid4())
    export_path = os.path.join(TEMP_DIR, f"{export_id}_export.pdf")
    doc.save(export_path)
    doc.close()

    return {"export_id": export_id}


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
