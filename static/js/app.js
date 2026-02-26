/**
 * PDFriendly — Belge İmzalama ve Düzenleme
 * v6: İmleç düzeltmesi, indirme düzeltmesi
 */

// ============================================================
// State
// ============================================================
const state = {
    fileId: null,
    pdfBytes: null,
    originalExtension: null,
    pdfDoc: null,
    currentPage: 1,
    totalPages: 0,
    scale: 1.5,
    fabricCanvas: null,
    pageAnnotations: {},
    // Current signature from modal (not yet saved persistently)
    currentSignatureDataUrl: null,
    // Active signature to place (from saved or current)
    activeSignatureDataUrl: null,
    textPlacementMode: false,
    signaturePlacementMode: false,
    signCtx: null,
    // Saved signatures from backend
    savedSignatures: [],
    // For text rectangle drawing
    isDrawingRect: false,
    rectStartX: 0,
    rectStartY: 0,
    tempRect: null,
    // Color picker
    signatureColor: '#000000',
    currentHue: 0,
    // Recent files
    recentFiles: [],
    currentFilename: null,
    // New tools
    activeTool: null, // 'highlight','strikethrough','underline','redact','arrow','rectangle'
    highlightColor: 'rgba(255,255,0,0.35)',
    // For new tool drawing
    isDrawingTool: false,
    toolStartX: 0,
    toolStartY: 0,
    tempToolObj: null,
    tempArrowLine: null,
    tempArrowHead: null,
    // Undo system
    history: [], // Stack of snapshots for the current page
    redoStack: [], // Stack of undone snapshots
};

// ============================================================
// DOM References
// ============================================================
const $ = (sel) => document.querySelector(sel);
const dom = {
    homeScreen: $('#homeScreen'),
    uploadSection: $('#uploadSection'),
    editorArea: $('#editorArea'),
    fileInput: $('#fileInput'),
    toolbarActions: $('#toolbarActions'),
    textControls: $('#textControls'),
    btnAddSignature: $('#btnAddSignature'),
    btnPlaceSignature: $('#btnPlaceSignature'),
    btnSavedSignatures: $('#btnSavedSignatures'),
    btnAddText: $('#btnAddText'),
    btnBold: $('#btnBold'),
    fontSize: $('#fontSize'),
    btnPrevPage: $('#btnPrevPage'),
    btnNextPage: $('#btnNextPage'),
    currentPage: $('#currentPage'),
    totalPages: $('#totalPages'),
    btnDownload: $('#btnDownload'),
    btnHome: $('#btnHome'),
    pdfCanvas: $('#pdfCanvas'),
    fabricCanvasEl: $('#fabricCanvas'),
    canvasContainer: $('#canvasContainer'),
    loadingOverlay: $('#loadingOverlay'),
    loadingText: $('#loadingText'),
    signatureModal: $('#signatureModal'),
    signaturePad: $('#signaturePad'),
    btnCloseSignModal: $('#btnCloseSignModal'),
    btnClearSignature: $('#btnClearSignature'),
    btnSaveSignature: $('#btnSaveSignature'),
    strokeThickness: $('#strokeThickness'),
    thicknessValue: $('#thicknessValue'),
    signatureName: $('#signatureName'),
    // Color picker
    colorPickerCanvas: $('#colorPickerCanvas'),
    hueBarCanvas: $('#hueBarCanvas'),
    colorPreview: $('#colorPreview'),
    colorHexInput: $('#colorHexInput'),
    // Recent files
    recentFilesList: $('#recentFilesList'),
    recentFilesEmpty: $('#recentFilesEmpty'),
    // Saved signatures panel
    signaturesPanel: $('#signaturesPanel'),
    signaturesList: $('#signaturesList'),
    signaturesEmpty: $('#signaturesEmpty'),
    btnCloseSigPanel: $('#btnCloseSigPanel'),
    // New tools
    btnHighlight: $('#btnHighlight'),
    highlightColors: $('#highlightColors'),
    btnStrikethrough: $('#btnStrikethrough'),
    btnUnderline: $('#btnUnderline'),
    btnRedact: $('#btnRedact'),
    btnArrow: $('#btnArrow'),
    btnRectangle: $('#btnRectangle'),
    btnInsertImage: $('#btnInsertImage'),
    imageInput: $('#imageInput'),
    btnRotatePage: $('#btnRotatePage'),
    btnDeletePage: $('#btnDeletePage'),
    btnUndo: $('#btnUndo'),
    btnRedo: $('#btnRedo'),
};

// ============================================================
// Utilities
// ============================================================
function showLoading(text = 'Yükleniyor...') {
    dom.loadingText.textContent = text;
    dom.loadingOverlay.style.display = 'flex';
}
function hideLoading() {
    dom.loadingOverlay.style.display = 'none';
}

function toast(msg, type = 'success') {
    const el = document.createElement('div');
    el.className = `toast ${type}`;
    el.textContent = msg;
    document.body.appendChild(el);
    setTimeout(() => el.remove(), 3200);
}

function exitAllModes() {
    state.textPlacementMode = false;
    state.signaturePlacementMode = false;
    state.isDrawingRect = false;
    if (state.tempRect && state.fabricCanvas) {
        state.fabricCanvas.remove(state.tempRect);
        state.tempRect = null;
    }
    // Clean up new tool drawing state
    state.activeTool = null;
    state.isDrawingTool = false;
    if (state.tempToolObj && state.fabricCanvas) {
        state.fabricCanvas.remove(state.tempToolObj);
        state.tempToolObj = null;
    }
    if (state.tempArrowLine && state.fabricCanvas) {
        state.fabricCanvas.remove(state.tempArrowLine);
        state.tempArrowLine = null;
    }
    if (state.tempArrowHead && state.fabricCanvas) {
        state.fabricCanvas.remove(state.tempArrowHead);
        state.tempArrowHead = null;
    }
    dom.btnAddText.classList.remove('active');
    if (dom.btnPlaceSignature) dom.btnPlaceSignature.classList.remove('active');
    // Deactivate new tool buttons
    const toolBtns = [dom.btnHighlight, dom.btnStrikethrough, dom.btnUnderline,
    dom.btnRedact, dom.btnArrow, dom.btnRectangle];
    toolBtns.forEach(btn => { if (btn) btn.classList.remove('active'); });
    if (dom.btnUndo) dom.btnUndo.classList.remove('active');
    if (dom.highlightColors) dom.highlightColors.style.display = 'none';
    if (state.fabricCanvas) {
        state.fabricCanvas.defaultCursor = 'default';
        state.fabricCanvas.selection = true;
        state.fabricCanvas.forEachObject(o => { o.selectable = true; });
        state.fabricCanvas.renderAll();
    }
}

function enterPlacementMode() {
    if (!state.fabricCanvas) return;
    state.fabricCanvas.defaultCursor = 'crosshair';
    state.fabricCanvas.selection = false;
    state.fabricCanvas.forEachObject(o => { o.selectable = false; });
    state.fabricCanvas.discardActiveObject();
    state.fabricCanvas.renderAll();
}

// ============================================================
// File Upload
// ============================================================
function initUpload() {
    const card = dom.uploadSection.querySelector('.upload-card');

    ['dragenter', 'dragover'].forEach(evt => {
        card.addEventListener(evt, e => { e.preventDefault(); card.classList.add('drag-over'); });
    });
    ['dragleave', 'drop'].forEach(evt => {
        card.addEventListener(evt, e => { e.preventDefault(); card.classList.remove('drag-over'); });
    });
    card.addEventListener('drop', e => {
        const file = e.dataTransfer.files[0];
        if (file) uploadFile(file);
    });

    dom.fileInput.addEventListener('change', () => {
        const file = dom.fileInput.files[0];
        if (file) uploadFile(file);
    });

    // Ana Menü button
    dom.btnHome.addEventListener('click', goToHome);
}

async function uploadFile(file) {
    const ext = file.name.split('.').pop().toLowerCase();
    if (ext !== 'pdf') {
        toast('Yalnızca PDF dosyaları desteklenir', 'error');
        return;
    }

    showLoading('PDF yükleniyor...');

    try {
        const reader = new FileReader();
        reader.onload = async (e) => {
            try {
                const buffer = e.target.result;
                state.pdfBytes = new Uint8Array(buffer); // Keep as Uint8Array

                // pdf-lib ile yükleyip sayfa sayısını alalım (aynı zamanda geçerli mi kontrolü)
                // Detached ArrayBuffer hatasını önlemek için slice(0) ile kopyasını gönderiyoruz
                const pdfDoc = await PDFLib.PDFDocument.load(state.pdfBytes.slice(0), { ignoreEncryption: true });

                state.fileId = "local_" + Date.now();
                state.totalPages = pdfDoc.getPageCount();
                state.originalExtension = '.pdf';
                state.currentFilename = file.name;
                state.currentPage = 1;
                state.pageAnnotations = {};

                await loadPDF();
                showEditor();

                // Save to IndexedDB (Recent Files local storage equivalent)
                await _saveRecentFileLocal(state.fileId, state.currentFilename, state.totalPages, state.pdfBytes);

                toast('Belge başarıyla yüklendi');
            } catch (err) {
                console.error(err);
                toast('Yükleme hatası: ' + err.message, 'error');
            } finally {
                hideLoading();
            }
        };
        reader.onerror = (err) => {
            console.error(err);
            toast('Dosya okuma hatası', 'error');
            hideLoading();
        };
        reader.readAsArrayBuffer(file);
    } catch (err) {
        console.error(err);
        toast('Yükleme hatası: ' + err.message, 'error');
        hideLoading();
    }
}

function showEditor() {
    dom.homeScreen.style.display = 'none';
    dom.editorArea.style.display = 'flex';
    dom.toolbarActions.style.display = 'flex';
    dom.btnDownload.style.display = 'inline-flex';
    dom.btnHome.style.display = 'inline-flex';
    dom.totalPages.textContent = state.totalPages;
    dom.currentPage.textContent = state.currentPage;

    // Show place signature button if there are saved signatures
    if (state.savedSignatures.length > 0) {
        dom.btnPlaceSignature.style.display = 'inline-flex';
    }
}

function goToHome() {
    // Reset editor state
    exitAllModes();
    if (state.fabricCanvas) {
        state.fabricCanvas.clear();
        state.fabricCanvas.renderAll();
    }
    state.fileId = null;
    state.pdfDoc = null;
    state.currentPage = 1;
    state.totalPages = 0;
    state.pageAnnotations = {};
    state.currentFilename = null;

    // Hide editor, show home
    dom.editorArea.style.display = 'none';
    dom.toolbarActions.style.display = 'none';
    dom.btnDownload.style.display = 'none';
    dom.btnHome.style.display = 'none';
    dom.textControls.style.display = 'none';
    dom.signaturesPanel.style.display = 'none';
    dom.homeScreen.style.display = 'flex';

    // Refresh recent files
    loadRecentFiles();

    // Reset file input so the same file can be re-selected
    dom.fileInput.value = '';
}

// ============================================================
// Local DB for Recent Files
// ============================================================
function getDB() {
    return new Promise((resolve, reject) => {
        const req = indexedDB.open('pdfriendly_db', 1);
        req.onupgradeneeded = e => {
            const db = e.target.result;
            if (!db.objectStoreNames.contains('recent')) {
                db.createObjectStore('recent', { keyPath: 'id' });
            }
        };
        req.onsuccess = () => resolve(req.result);
        req.onerror = () => reject(req.error);
    });
}

async function _saveRecentFileLocal(id, filename, page_count, pdfBytes) {
    try {
        const db = await getDB();
        const tx = db.transaction('recent', 'readwrite');
        const store = tx.objectStore('recent');

        const timestamp = new Date().toISOString();
        const record = { id, filename, page_count, saved_at: timestamp, pdfBytes };
        store.put(record);

        // Load recents to memory
        state.recentFiles = [{ id, file_id: id, filename, page_count, saved_at: timestamp }, ...state.recentFiles.filter(f => f.id !== id)].slice(0, 10);
    } catch (err) {
        console.error("IndexedDB error", err);
    }
}

async function _loadRecentFilesLocal() {
    try {
        const db = await getDB();
        return new Promise((resolve) => {
            const tx = db.transaction('recent', 'readonly');
            const store = tx.objectStore('recent');
            const req = store.getAll();
            req.onsuccess = () => {
                const files = req.result || [];
                files.sort((a, b) => new Date(b.saved_at) - new Date(a.saved_at));
                // Only keep metadata in state, not full bytes
                resolve(files.map(f => ({
                    id: f.id,
                    file_id: f.id,
                    filename: f.filename,
                    page_count: f.page_count,
                    saved_at: f.saved_at
                })));
            };
        });
    } catch (err) {
        return [];
    }
}

async function _getRecentFileBytesLocal(id) {
    try {
        const db = await getDB();
        return new Promise((resolve) => {
            const tx = db.transaction('recent', 'readonly');
            const store = tx.objectStore('recent');
            const req = store.get(id);
            req.onsuccess = () => {
                resolve(req.result ? req.result.pdfBytes : null);
            };
        });
    } catch (err) {
        return null;
    }
}

async function _deleteRecentFileLocal(id) {
    try {
        const db = await getDB();
        const tx = db.transaction('recent', 'readwrite');
        tx.objectStore('recent').delete(id);
    } catch (err) { }
}

async function loadRecentFiles() {
    state.recentFiles = await _loadRecentFilesLocal();
    renderRecentFiles();
}

function renderRecentFiles() {
    dom.recentFilesList.innerHTML = '';

    if (state.recentFiles.length === 0) {
        dom.recentFilesEmpty.style.display = 'block';
        return;
    }
    dom.recentFilesEmpty.style.display = 'none';

    state.recentFiles.forEach(file => {
        const card = document.createElement('div');
        card.className = 'recent-file-card';

        const dateStr = formatDate(file.saved_at);

        card.innerHTML = `
            <div class="recent-file-icon">
                <svg viewBox="0 0 24 24" width="18" height="18" fill="none" stroke="currentColor" stroke-width="2"
                    stroke-linecap="round" stroke-linejoin="round">
                    <path d="M14 2H6a2 2 0 0 0-2 2v16a2 2 0 0 0 2 2h12a2 2 0 0 0 2-2V8z" />
                    <polyline points="14 2 14 8 20 8" />
                </svg>
            </div>
            <div class="recent-file-info">
                <div class="recent-file-name">${escapeHtml(file.filename)}</div>
                <div class="recent-file-meta">
                    <span>${file.page_count || 1} sayfa</span>
                </div>
                <div class="recent-file-date">${dateStr}</div>
            </div>
            <button class="recent-file-delete" data-id="${file.id}" title="Kaldır">&times;</button>
        `;

        // Click card to re-open file
        card.addEventListener('click', (e) => {
            // Don't open if clicking the delete button
            if (e.target.closest('.recent-file-delete')) return;
            openRecentFile(file);
        });

        // Delete button
        card.querySelector('.recent-file-delete').addEventListener('click', async (e) => {
            e.stopPropagation();
            await _deleteRecentFileLocal(file.id);
            state.recentFiles = state.recentFiles.filter(f => f.id !== file.id);
            renderRecentFiles();
            toast('Kayıt kaldırıldı');
        });

        dom.recentFilesList.appendChild(card);
    });
}

async function openRecentFile(file) {
    showLoading('Dosya açılıyor...');
    try {
        const bytes = await _getRecentFileBytesLocal(file.id);
        if (!bytes) {
            toast('Dosya artık mevcut değil', 'error');
            hideLoading();
            return;
        }

        state.pdfBytes = new Uint8Array(bytes);
        state.fileId = file.file_id;
        state.totalPages = file.page_count || 1;
        state.originalExtension = '.pdf';
        state.currentFilename = file.filename;
        state.currentPage = 1;
        state.pageAnnotations = {};

        await loadPDF();
        showEditor();

        toast(`"${file.filename}" açıldı — düzenlemeye devam edebilirsiniz`);
    } catch (err) {
        toast('Dosya açılırken hata oluştu', 'error');
    } finally {
        hideLoading();
    }
}

function formatDate(isoStr) {
    try {
        const d = new Date(isoStr);
        const day = String(d.getDate()).padStart(2, '0');
        const month = String(d.getMonth() + 1).padStart(2, '0');
        const year = d.getFullYear();
        const hour = String(d.getHours()).padStart(2, '0');
        const min = String(d.getMinutes()).padStart(2, '0');
        return `${day}.${month}.${year} ${hour}:${min}`;
    } catch {
        return isoStr;
    }
}

function escapeHtml(str) {
    const div = document.createElement('div');
    div.textContent = str;
    return div.innerHTML;
}

// ============================================================
// PDF Rendering
// ============================================================
async function loadPDF(skipSave = false) {
    // Instead of fetch /api/pdf, we load directly from Uint8Array
    // Slice ensures PDF.js Worker doesn't transfer/detach our original ArrayBuffer
    state.pdfDoc = await pdfjsLib.getDocument({ data: state.pdfBytes.slice(0) }).promise;
    await renderPage(state.currentPage, skipSave);
}

async function renderPage(pageNum, skipSave = false) {
    if (!skipSave) saveCurrentPageAnnotations();
    state.currentPage = pageNum;
    dom.currentPage.textContent = pageNum;

    const page = await state.pdfDoc.getPage(pageNum);
    const viewport = page.getViewport({ scale: state.scale });

    dom.pdfCanvas.width = viewport.width;
    dom.pdfCanvas.height = viewport.height;

    const ctx = dom.pdfCanvas.getContext('2d');
    await page.render({ canvasContext: ctx, viewport }).promise;

    dom.canvasContainer.style.width = viewport.width + 'px';
    dom.canvasContainer.style.height = viewport.height + 'px';

    initFabricCanvas(viewport.width, viewport.height);
    restorePageAnnotations(pageNum);
}

// ============================================================
// Fabric.js Canvas
// ============================================================
function initFabricCanvas(w, h) {
    if (state.fabricCanvas) {
        state.fabricCanvas.setWidth(w);
        state.fabricCanvas.setHeight(h);
        state.fabricCanvas.clear();
        state.fabricCanvas.renderAll();
    } else {
        state.fabricCanvas = new fabric.Canvas('fabricCanvas', {
            width: w,
            height: h,
            selection: true,
            preserveObjectStacking: true,
        });

        state.fabricCanvas.on('selection:created', onObjectSelected);
        state.fabricCanvas.on('selection:updated', onObjectSelected);
        state.fabricCanvas.on('selection:cleared', () => {
            dom.textControls.style.display = 'none';
        });

        state.fabricCanvas.on('mouse:down', onMouseDown);
        state.fabricCanvas.on('mouse:move', onMouseMove);
        state.fabricCanvas.on('mouse:up', onMouseUp);

        document.addEventListener('keydown', (e) => {
            if (e.key === 'Delete' && state.fabricCanvas) {
                const active = state.fabricCanvas.getActiveObject();
                if (active && !active.isEditing) {
                    state.fabricCanvas.remove(active);
                    state.fabricCanvas.discardActiveObject();
                    state.fabricCanvas.renderAll();
                }
            }
            if (e.key === 'Escape') {
                exitAllModes();
            }
        });
    }
}

// ============================================================
// Mouse Handlers for Placement Modes
// ============================================================
function onMouseDown(opt) {
    if (opt.target) return;
    const pointer = state.fabricCanvas.getPointer(opt.e);

    // Signature placement: click to place
    if (state.signaturePlacementMode && state.activeSignatureDataUrl) {
        placeSignatureAtPoint(pointer.x, pointer.y);
        pushToHistory(); // Save after placing
        return;
    }

    // Text placement: start drawing rectangle
    if (state.textPlacementMode) {
        state.isDrawingRect = true;
        state.rectStartX = pointer.x;
        state.rectStartY = pointer.y;

        state.tempRect = new fabric.Rect({
            left: pointer.x,
            top: pointer.y,
            width: 0,
            height: 0,
            fill: 'rgba(108, 99, 255, 0.08)',
            stroke: '#6C63FF',
            strokeWidth: 1.5,
            strokeDashArray: [5, 3],
            selectable: false,
            evented: false,
        });
        state.fabricCanvas.add(state.tempRect);
        state.fabricCanvas.renderAll();
        return;
    }

    // New tools: start drawing
    if (state.activeTool) {
        state.isDrawingTool = true;
        state.toolStartX = pointer.x;
        state.toolStartY = pointer.y;

        if (state.activeTool === 'arrow') {
            // Preview line for arrow
            state.tempArrowLine = new fabric.Line([pointer.x, pointer.y, pointer.x, pointer.y], {
                stroke: '#E53935',
                strokeWidth: 2,
                selectable: false,
                evented: false,
            });
            state.fabricCanvas.add(state.tempArrowLine);
        } else if (state.activeTool === 'strikethrough' || state.activeTool === 'underline') {
            // Direct line preview for these tools as requested
            state.tempArrowLine = new fabric.Line([pointer.x, pointer.y, pointer.x, pointer.y], {
                stroke: state.activeTool === 'strikethrough' ? '#E53935' : '#1A1D2E',
                strokeWidth: 2,
                selectable: false,
                evented: false,
            });
            state.fabricCanvas.add(state.tempArrowLine);
        } else {
            // Preview rect for highlight, redact, rectangle
            let previewFill = 'rgba(108, 99, 255, 0.08)';
            let previewStroke = '#6C63FF';
            if (state.activeTool === 'highlight') {
                previewFill = state.highlightColor;
                previewStroke = 'transparent';
            } else if (state.activeTool === 'redact') {
                previewFill = 'rgba(0,0,0,0.5)';
                previewStroke = 'transparent';
            } else if (state.activeTool === 'rectangle') {
                previewFill = 'transparent';
                previewStroke = '#E53935';
            }
            state.tempToolObj = new fabric.Rect({
                left: pointer.x,
                top: pointer.y,
                width: 0,
                height: 0,
                fill: previewFill,
                stroke: previewStroke,
                strokeWidth: state.activeTool === 'rectangle' ? 2 : 1,
                strokeDashArray: (state.activeTool === 'highlight' || state.activeTool === 'redact') ? null : [5, 3],
                selectable: false,
                evented: false,
            });
            state.fabricCanvas.add(state.tempToolObj);
        }
        state.fabricCanvas.renderAll();
        return;
    }
}

function onMouseMove(opt) {
    // Text rect drawing
    if (state.isDrawingRect && state.tempRect) {
        const pointer = state.fabricCanvas.getPointer(opt.e);
        const left = Math.min(state.rectStartX, pointer.x);
        const top = Math.min(state.rectStartY, pointer.y);
        const width = Math.abs(pointer.x - state.rectStartX);
        const height = Math.abs(pointer.y - state.rectStartY);
        state.tempRect.set({ left, top, width, height });
        state.fabricCanvas.renderAll();
        return;
    }

    // New tools drawing
    if (!state.isDrawingTool) return;
    const pointer = state.fabricCanvas.getPointer(opt.e);

    if ((state.activeTool === 'arrow' || state.activeTool === 'strikethrough' || state.activeTool === 'underline') && state.tempArrowLine) {
        state.tempArrowLine.set({ x2: pointer.x, y2: pointer.y });
        state.fabricCanvas.renderAll();
        return;
    }

    if (state.tempToolObj) {
        const left = Math.min(state.toolStartX, pointer.x);
        const top = Math.min(state.toolStartY, pointer.y);
        const width = Math.abs(pointer.x - state.toolStartX);
        const height = Math.abs(pointer.y - state.toolStartY);
        state.tempToolObj.set({ left, top, width, height });
        state.fabricCanvas.renderAll();
    }
}

function onMouseUp(opt) {
    // Text rectangle drawing
    if (state.isDrawingRect && state.tempRect) {
        const pointer = state.fabricCanvas.getPointer(opt.e);
        const left = Math.min(state.rectStartX, pointer.x);
        const top = Math.min(state.rectStartY, pointer.y);
        let width = Math.abs(pointer.x - state.rectStartX);
        let height = Math.abs(pointer.y - state.rectStartY);

        state.fabricCanvas.remove(state.tempRect);
        state.tempRect = null;
        state.isDrawingRect = false;

        if (width < 30) width = 200;
        if (height < 20) height = 30;

        const textObj = new fabric.IText('Yazın...', {
            left: left,
            top: top,
            width: width,
            fontSize: parseInt(dom.fontSize.value) || 16,
            fontWeight: dom.btnBold.classList.contains('active') ? 'bold' : 'normal',
            fontFamily: 'Inter, Helvetica, Arial, sans-serif',
            fill: '#000000',
            cornerColor: '#6C63FF',
            cornerStrokeColor: '#6C63FF',
            borderColor: '#6C63FF',
            cornerSize: 10,
            transparentCorners: false,
            cornerStyle: 'circle',
            editable: true,
        });

        exitAllModes();

        state.fabricCanvas.add(textObj);
        state.fabricCanvas.setActiveObject(textObj);
        state.fabricCanvas.renderAll();

        setTimeout(() => {
            textObj.enterEditing();
            textObj.selectAll();
            state.fabricCanvas.renderAll();
        }, 50);

        dom.textControls.style.display = 'flex';
        toast('Metin kutusu oluşturuldu — yazabilirsiniz');
        pushToHistory();
        return;
    }

    // New tools finalization
    if (!state.isDrawingTool) return;
    state.isDrawingTool = false;
    const pointer = state.fabricCanvas.getPointer(opt.e);
    const tool = state.activeTool;

    // Arrow finalization
    if (tool === 'arrow') {
        if (state.tempArrowLine) {
            state.fabricCanvas.remove(state.tempArrowLine);
            state.tempArrowLine = null;
        }
        const dx = pointer.x - state.toolStartX;
        const dy = pointer.y - state.toolStartY;
        const len = Math.sqrt(dx * dx + dy * dy);
        if (len < 10) return; // too short

        const angle = Math.atan2(dy, dx) * (180 / Math.PI);
        const headSize = Math.min(14, len / 3);

        const line = new fabric.Line([state.toolStartX, state.toolStartY, pointer.x, pointer.y], {
            stroke: '#E53935',
            strokeWidth: 2,
            selectable: false,
            evented: false,
        });
        const head = new fabric.Triangle({
            left: pointer.x,
            top: pointer.y,
            originX: 'center',
            originY: 'center',
            angle: angle + 90,
            width: headSize,
            height: headSize,
            fill: '#E53935',
            selectable: false,
            evented: false,
        });

        const group = new fabric.Group([line, head], {
            cornerColor: '#6C63FF',
            cornerStrokeColor: '#6C63FF',
            borderColor: '#6C63FF',
            cornerSize: 10,
            transparentCorners: false,
            cornerStyle: 'circle',
            _pdfriendlyType: 'arrow',
        });
        state.fabricCanvas.add(group);
        state.fabricCanvas.setActiveObject(group);
        state.fabricCanvas.renderAll();
        return;
    }

    // Line-based tools finalization
    if (tool === 'strikethrough' || tool === 'underline') {
        if (state.tempArrowLine) {
            state.fabricCanvas.remove(state.tempArrowLine);
            state.tempArrowLine = null;
        }
        const dx = pointer.x - state.toolStartX;
        const dy = pointer.y - state.toolStartY;
        const len = Math.sqrt(dx * dx + dy * dy);
        if (len < 5) return;

        const line = new fabric.Line([state.toolStartX, state.toolStartY, pointer.x, pointer.y], {
            stroke: tool === 'strikethrough' ? '#E53935' : '#1A1D2E',
            strokeWidth: 2,
            cornerColor: '#6C63FF',
            cornerStrokeColor: '#6C63FF',
            borderColor: '#6C63FF',
            cornerSize: 10,
            transparentCorners: false,
            cornerStyle: 'circle',
            _pdfriendlyType: tool,
        });
        state.fabricCanvas.add(line);
        state.fabricCanvas.renderAll();
        pushToHistory();
        return;
    }

    // Rect-based tools finalization
    if (state.tempToolObj) {
        state.fabricCanvas.remove(state.tempToolObj);
        state.tempToolObj = null;
    }

    const left = Math.min(state.toolStartX, pointer.x);
    const top = Math.min(state.toolStartY, pointer.y);
    let width = Math.abs(pointer.x - state.toolStartX);
    let height = Math.abs(pointer.y - state.toolStartY);
    if (width < 3 && height < 3) return; // too small

    const commonProps = {
        left, top, width, height,
        cornerColor: '#6C63FF',
        cornerStrokeColor: '#6C63FF',
        borderColor: '#6C63FF',
        cornerSize: 10,
        transparentCorners: false,
        cornerStyle: 'circle',
    };

    if (tool === 'highlight') {
        const rect = new fabric.Rect({
            ...commonProps,
            fill: state.highlightColor,
            stroke: 'transparent',
            strokeWidth: 0,
            _pdfriendlyType: 'highlight',
        });
        state.fabricCanvas.add(rect);
    } else if (tool === 'redact') {
        const rect = new fabric.Rect({
            ...commonProps,
            fill: '#000000',
            stroke: 'transparent',
            strokeWidth: 0,
            _pdfriendlyType: 'redact',
        });
        state.fabricCanvas.add(rect);
    } else if (tool === 'rectangle') {
        const rect = new fabric.Rect({
            ...commonProps,
            fill: 'transparent',
            stroke: '#E53935',
            strokeWidth: 2,
            _pdfriendlyType: 'rectangle',
        });
        state.fabricCanvas.add(rect);
    }

    state.fabricCanvas.renderAll();
    pushToHistory();
}

function placeSignatureAtPoint(x, y) {
    fabric.Image.fromURL(state.activeSignatureDataUrl, (img) => {
        img.set({
            left: x - (img.width / 2),
            top: y - (img.height / 2),
            cornerColor: '#6C63FF',
            cornerStrokeColor: '#6C63FF',
            borderColor: '#6C63FF',
            cornerSize: 10,
            transparentCorners: false,
            cornerStyle: 'circle',
        });

        exitAllModes();

        state.fabricCanvas.add(img);
        state.fabricCanvas.setActiveObject(img);
        state.fabricCanvas.renderAll();
    });

    toast('İmza eklendi — sürükleyip boyutlandırabilirsiniz');
}

function onObjectSelected(e) {
    const obj = e.selected ? e.selected[0] : state.fabricCanvas.getActiveObject();
    if (obj && obj.type === 'i-text') {
        dom.textControls.style.display = 'flex';
        dom.btnBold.classList.toggle('active', obj.fontWeight === 'bold');
        dom.fontSize.value = obj.fontSize || 16;
    } else {
        dom.textControls.style.display = 'none';
    }
}

function saveCurrentPageAnnotations() {
    if (!state.fabricCanvas) return;
    const json = state.fabricCanvas.toJSON(['type', 'src', '_pdfriendlyType']);
    state.pageAnnotations[state.currentPage] = json;
}

function restorePageAnnotations(pageNum) {
    if (!state.fabricCanvas) return;
    const json = state.pageAnnotations[pageNum];
    if (json) {
        state.fabricCanvas.loadFromJSON(json, () => {
            state.fabricCanvas.renderAll();
            // Reset history for the new page context
            state.history = [JSON.stringify(state.fabricCanvas.toJSON(['type', 'src', '_pdfriendlyType']))];
        });
    } else {
        state.fabricCanvas.clear();
        state.history = [JSON.stringify(state.fabricCanvas.toJSON(['type', 'src', '_pdfriendlyType']))];
    }
}

// ============================================================
// History / Undo System
// ============================================================
function pushToHistory() {
    if (!state.fabricCanvas) return;
    const snapshot = JSON.stringify(state.fabricCanvas.toJSON(['type', 'src', '_pdfriendlyType']));
    // Only push if different from last
    if (state.history.length > 0 && state.history[state.history.length - 1] === snapshot) return;

    state.history.push(snapshot);
    if (state.history.length > 50) state.history.shift(); // Limit stack
    state.redoStack = []; // Clear redo stack on new action
}

function undo() {
    if (!state.fabricCanvas || state.history.length <= 1) {
        toast('Geri alınacak işlem yok', 'error');
        return;
    }

    const currentSnapshot = state.history.pop();
    state.redoStack.push(currentSnapshot);

    const prevState = state.history[state.history.length - 1];

    state.fabricCanvas.loadFromJSON(prevState, () => {
        state.fabricCanvas.renderAll();
        saveCurrentPageAnnotations();
        toast('Geri alındı');
    });
}

function redo() {
    if (!state.fabricCanvas || state.redoStack.length === 0) {
        toast('İleri alınacak işlem yok', 'error');
        return;
    }

    const nextState = state.redoStack.pop();
    state.history.push(nextState);

    state.fabricCanvas.loadFromJSON(nextState, () => {
        state.fabricCanvas.renderAll();
        saveCurrentPageAnnotations();
        toast('İleri alındı');
    });
}

// ============================================================
// Page Navigation
// ============================================================
function initPageNav() {
    dom.btnPrevPage.addEventListener('click', async () => {
        if (state.currentPage > 1) await renderPage(state.currentPage - 1);
    });
    dom.btnNextPage.addEventListener('click', async () => {
        if (state.currentPage < state.totalPages) await renderPage(state.currentPage + 1);
    });
}

// ============================================================
// Signature Pad (Drawing)
// ============================================================
function setupSignatureCanvas() {
    const canvas = dom.signaturePad;
    const ctx = canvas.getContext('2d');
    state.signCtx = ctx;

    const dpr = window.devicePixelRatio || 1;
    const rect = canvas.getBoundingClientRect();
    canvas.width = rect.width * dpr;
    canvas.height = rect.height * dpr;
    ctx.scale(dpr, dpr);
    canvas.style.width = rect.width + 'px';
    canvas.style.height = rect.height + 'px';

    const thickness = parseFloat(dom.strokeThickness.value) || 2.5;
    ctx.strokeStyle = state.signatureColor;
    ctx.lineWidth = thickness;
    ctx.lineCap = 'round';
    ctx.lineJoin = 'round';
}

function initSignaturePad() {
    const canvas = dom.signaturePad;
    let drawing = false;
    let lastX, lastY;

    canvas.addEventListener('mousedown', (e) => {
        drawing = true;
        const r = canvas.getBoundingClientRect();
        lastX = e.clientX - r.left;
        lastY = e.clientY - r.top;
    });
    canvas.addEventListener('mousemove', (e) => {
        if (!drawing) return;
        const ctx = state.signCtx;
        if (!ctx) return;
        const r = canvas.getBoundingClientRect();
        const x = e.clientX - r.left;
        const y = e.clientY - r.top;
        ctx.beginPath();
        ctx.moveTo(lastX, lastY);
        ctx.lineTo(x, y);
        ctx.stroke();
        lastX = x;
        lastY = y;
    });
    canvas.addEventListener('mouseup', () => { drawing = false; });
    canvas.addEventListener('mouseleave', () => { drawing = false; });

    // Touch
    canvas.addEventListener('touchstart', (e) => {
        e.preventDefault();
        drawing = true;
        const r = canvas.getBoundingClientRect();
        const t = e.touches[0];
        lastX = t.clientX - r.left;
        lastY = t.clientY - r.top;
    });
    canvas.addEventListener('touchmove', (e) => {
        e.preventDefault();
        if (!drawing) return;
        const ctx = state.signCtx;
        if (!ctx) return;
        const r = canvas.getBoundingClientRect();
        const t = e.touches[0];
        const x = t.clientX - r.left;
        const y = t.clientY - r.top;
        ctx.beginPath();
        ctx.moveTo(lastX, lastY);
        ctx.lineTo(x, y);
        ctx.stroke();
        lastX = x;
        lastY = y;
    });
    canvas.addEventListener('touchend', () => { drawing = false; });

    // Stroke thickness slider
    dom.strokeThickness.addEventListener('input', () => {
        const val = parseFloat(dom.strokeThickness.value);
        dom.thicknessValue.textContent = val;
        if (state.signCtx) {
            state.signCtx.lineWidth = val;
        }
    });

    // Buttons
    dom.btnAddSignature.addEventListener('click', openSignatureModal);
    dom.btnCloseSignModal.addEventListener('click', closeSignatureModal);
    dom.btnClearSignature.addEventListener('click', clearSignaturePad);
    dom.btnSaveSignature.addEventListener('click', saveSignaturePersistent);

    // "İmza At" — uses the first saved signature or the most recently created one
    dom.btnPlaceSignature.addEventListener('click', (e) => {
        e.preventDefault();
        if (!state.activeSignatureDataUrl && state.savedSignatures.length === 0) {
            toast('Önce "İmza Oluştur" ile bir imza çizin', 'error');
            return;
        }
        if (!state.fabricCanvas) return;

        // Use last active signature, or last saved
        if (!state.activeSignatureDataUrl && state.savedSignatures.length > 0) {
            state.activeSignatureDataUrl = state.savedSignatures[state.savedSignatures.length - 1].imageData;
        }

        if (state.signaturePlacementMode) {
            exitAllModes();
            return;
        }

        exitAllModes();
        state.signaturePlacementMode = true;
        dom.btnPlaceSignature.classList.add('active');
        enterPlacementMode();
        toast('Belge üzerinde imzayı yerleştirmek istediğiniz noktaya tıklayın');
    });

    // Saved signatures panel toggle
    dom.btnSavedSignatures.addEventListener('click', () => {
        const panel = dom.signaturesPanel;
        if (panel.style.display === 'none' || panel.style.display === '') {
            panel.style.display = 'block';
            renderSavedSignatures();
        } else {
            panel.style.display = 'none';
        }
    });

    dom.btnCloseSigPanel.addEventListener('click', () => {
        dom.signaturesPanel.style.display = 'none';
    });
}

function openSignatureModal() {
    dom.signatureModal.style.display = 'flex';
    setTimeout(() => {
        setupSignatureCanvas();
        clearSignaturePad();
        initColorPicker();
    }, 50);
}

function closeSignatureModal() {
    dom.signatureModal.style.display = 'none';
}

function clearSignaturePad() {
    const canvas = dom.signaturePad;
    const ctx = state.signCtx;
    if (!ctx) return;
    const dpr = window.devicePixelRatio || 1;
    ctx.clearRect(0, 0, canvas.width / dpr, canvas.height / dpr);
    // Restore color after clearing
    ctx.strokeStyle = state.signatureColor;
}

// ============================================================
// Color Picker
// ============================================================
function hslToRgb(h, s, l) {
    h /= 360; s /= 100; l /= 100;
    let r, g, b;
    if (s === 0) {
        r = g = b = l;
    } else {
        const hue2rgb = (p, q, t) => {
            if (t < 0) t += 1;
            if (t > 1) t -= 1;
            if (t < 1 / 6) return p + (q - p) * 6 * t;
            if (t < 1 / 2) return q;
            if (t < 2 / 3) return p + (q - p) * (2 / 3 - t) * 6;
            return p;
        };
        const q = l < 0.5 ? l * (1 + s) : l + s - l * s;
        const p = 2 * l - q;
        r = hue2rgb(p, q, h + 1 / 3);
        g = hue2rgb(p, q, h);
        b = hue2rgb(p, q, h - 1 / 3);
    }
    return [Math.round(r * 255), Math.round(g * 255), Math.round(b * 255)];
}

function rgbToHex(r, g, b) {
    return '#' + [r, g, b].map(v => v.toString(16).padStart(2, '0')).join('');
}

function hexToRgbValues(hex) {
    hex = hex.replace('#', '');
    if (hex.length === 3) hex = hex.split('').map(c => c + c).join('');
    if (hex.length !== 6) return null;
    const r = parseInt(hex.substring(0, 2), 16);
    const g = parseInt(hex.substring(2, 4), 16);
    const b = parseInt(hex.substring(4, 6), 16);
    if (isNaN(r) || isNaN(g) || isNaN(b)) return null;
    return [r, g, b];
}

function rgbToHsl(r, g, b) {
    r /= 255; g /= 255; b /= 255;
    const max = Math.max(r, g, b), min = Math.min(r, g, b);
    let h, s, l = (max + min) / 2;
    if (max === min) {
        h = s = 0;
    } else {
        const d = max - min;
        s = l > 0.5 ? d / (2 - max - min) : d / (max + min);
        switch (max) {
            case r: h = ((g - b) / d + (g < b ? 6 : 0)) / 6; break;
            case g: h = ((b - r) / d + 2) / 6; break;
            case b: h = ((r - g) / d + 4) / 6; break;
        }
    }
    return [Math.round(h * 360), Math.round(s * 100), Math.round(l * 100)];
}

function drawHueBar() {
    const canvas = dom.hueBarCanvas;
    const ctx = canvas.getContext('2d');
    const w = canvas.width;
    const h = canvas.height;
    const gradient = ctx.createLinearGradient(0, 0, w, 0);
    for (let i = 0; i <= 360; i += 30) {
        gradient.addColorStop(i / 360, `hsl(${i}, 100%, 50%)`);
    }
    ctx.fillStyle = gradient;
    ctx.fillRect(0, 0, w, h);
}

function drawSLCanvas(hue) {
    const canvas = dom.colorPickerCanvas;
    const ctx = canvas.getContext('2d');
    const w = canvas.width;
    const h = canvas.height;
    ctx.clearRect(0, 0, w, h);

    // Draw base hue color
    ctx.fillStyle = `hsl(${hue}, 100%, 50%)`;
    ctx.fillRect(0, 0, w, h);

    // White gradient (left to right)
    const whiteGrad = ctx.createLinearGradient(0, 0, w, 0);
    whiteGrad.addColorStop(0, 'rgba(255, 255, 255, 1)');
    whiteGrad.addColorStop(1, 'rgba(255, 255, 255, 0)');
    ctx.fillStyle = whiteGrad;
    ctx.fillRect(0, 0, w, h);

    // Black gradient (top to bottom)
    const blackGrad = ctx.createLinearGradient(0, 0, 0, h);
    blackGrad.addColorStop(0, 'rgba(0, 0, 0, 0)');
    blackGrad.addColorStop(1, 'rgba(0, 0, 0, 1)');
    ctx.fillStyle = blackGrad;
    ctx.fillRect(0, 0, w, h);
}

function updateColorUI(hex) {
    state.signatureColor = hex;
    dom.colorPreview.style.background = hex;
    dom.colorHexInput.value = hex.toUpperCase();
    if (state.signCtx) {
        state.signCtx.strokeStyle = hex;
    }
}

function pickColorFromCanvas(e) {
    const canvas = dom.colorPickerCanvas;
    const rect = canvas.getBoundingClientRect();
    const scaleX = canvas.width / rect.width;
    const scaleY = canvas.height / rect.height;
    const x = Math.max(0, Math.min((e.clientX - rect.left) * scaleX, canvas.width - 1));
    const y = Math.max(0, Math.min((e.clientY - rect.top) * scaleY, canvas.height - 1));
    const ctx = canvas.getContext('2d');
    const pixel = ctx.getImageData(Math.round(x), Math.round(y), 1, 1).data;
    const hex = rgbToHex(pixel[0], pixel[1], pixel[2]);
    updateColorUI(hex);
}

function pickHueFromBar(e) {
    const canvas = dom.hueBarCanvas;
    const rect = canvas.getBoundingClientRect();
    const x = Math.max(0, Math.min(e.clientX - rect.left, rect.width));
    const hue = Math.round((x / rect.width) * 360);
    state.currentHue = hue;
    drawSLCanvas(hue);
}

let _slDragging = false;
let _hueDragging = false;

function initColorPicker() {
    const slCanvas = dom.colorPickerCanvas;
    const hueCanvas = dom.hueBarCanvas;

    // Set canvas internal resolution
    slCanvas.width = 200;
    slCanvas.height = 150;
    hueCanvas.width = 200;
    hueCanvas.height = 16;

    // Determine initial hue from current color
    const rgb = hexToRgbValues(state.signatureColor);
    if (rgb) {
        const [h] = rgbToHsl(rgb[0], rgb[1], rgb[2]);
        state.currentHue = h;
    }

    drawHueBar();
    drawSLCanvas(state.currentHue);
    updateColorUI(state.signatureColor);

    // Remove old listeners by cloning
    const newSL = slCanvas.cloneNode(true);
    slCanvas.parentNode.replaceChild(newSL, slCanvas);
    dom.colorPickerCanvas = newSL;

    const newHue = hueCanvas.cloneNode(true);
    hueCanvas.parentNode.replaceChild(newHue, hueCanvas);
    dom.hueBarCanvas = newHue;

    // Re-draw after clone
    drawHueBar();
    drawSLCanvas(state.currentHue);

    // SL Canvas events
    dom.colorPickerCanvas.addEventListener('mousedown', (e) => {
        _slDragging = true;
        pickColorFromCanvas(e);
    });
    document.addEventListener('mousemove', (e) => {
        if (_slDragging) pickColorFromCanvas(e);
    });
    document.addEventListener('mouseup', () => { _slDragging = false; });

    // Touch support for SL
    dom.colorPickerCanvas.addEventListener('touchstart', (e) => {
        e.preventDefault();
        _slDragging = true;
        pickColorFromCanvas(e.touches[0]);
    });
    dom.colorPickerCanvas.addEventListener('touchmove', (e) => {
        e.preventDefault();
        if (_slDragging) pickColorFromCanvas(e.touches[0]);
    });
    dom.colorPickerCanvas.addEventListener('touchend', () => { _slDragging = false; });

    // Hue Bar events
    dom.hueBarCanvas.addEventListener('mousedown', (e) => {
        _hueDragging = true;
        pickHueFromBar(e);
    });
    document.addEventListener('mousemove', (e) => {
        if (_hueDragging) pickHueFromBar(e);
    });
    document.addEventListener('mouseup', () => { _hueDragging = false; });

    // Touch support for Hue
    dom.hueBarCanvas.addEventListener('touchstart', (e) => {
        e.preventDefault();
        _hueDragging = true;
        pickHueFromBar(e.touches[0]);
    });
    dom.hueBarCanvas.addEventListener('touchmove', (e) => {
        e.preventDefault();
        if (_hueDragging) pickHueFromBar(e.touches[0]);
    });
    dom.hueBarCanvas.addEventListener('touchend', () => { _hueDragging = false; });

    // Hex input
    dom.colorHexInput.addEventListener('input', () => {
        let val = dom.colorHexInput.value.trim();
        if (!val.startsWith('#')) val = '#' + val;
        if (/^#[0-9A-Fa-f]{6}$/.test(val)) {
            const rgb = hexToRgbValues(val);
            if (rgb) {
                const [h] = rgbToHsl(rgb[0], rgb[1], rgb[2]);
                state.currentHue = h;
                drawSLCanvas(h);
                updateColorUI(val);
            }
        }
    });

    dom.colorHexInput.addEventListener('blur', () => {
        let val = dom.colorHexInput.value.trim();
        if (!val.startsWith('#')) val = '#' + val;
        if (!/^#[0-9A-Fa-f]{6}$/.test(val)) {
            dom.colorHexInput.value = state.signatureColor.toUpperCase();
        }
    });
}

function createTransparentSignature() {
    const canvas = dom.signaturePad;
    const tempCanvas = document.createElement('canvas');
    tempCanvas.width = canvas.width;
    tempCanvas.height = canvas.height;
    const tempCtx = tempCanvas.getContext('2d');
    tempCtx.drawImage(canvas, 0, 0);

    // Make white/light pixels transparent
    const imgData = tempCtx.getImageData(0, 0, tempCanvas.width, tempCanvas.height);
    const data = imgData.data;
    for (let i = 0; i < data.length; i += 4) {
        if (data[i] > 230 && data[i + 1] > 230 && data[i + 2] > 230) {
            data[i + 3] = 0;
        }
    }
    tempCtx.putImageData(imgData, 0, 0);

    // Crop to content bounds
    const cropped = cropToContent(tempCanvas);
    return cropped.toDataURL('image/png');
}

function cropToContent(canvas) {
    const ctx = canvas.getContext('2d');
    const imgData = ctx.getImageData(0, 0, canvas.width, canvas.height);
    const data = imgData.data;

    let minX = canvas.width, minY = canvas.height, maxX = 0, maxY = 0;
    for (let y = 0; y < canvas.height; y++) {
        for (let x = 0; x < canvas.width; x++) {
            const idx = (y * canvas.width + x) * 4;
            if (data[idx + 3] > 10) { // non-transparent pixel
                if (x < minX) minX = x;
                if (x > maxX) maxX = x;
                if (y < minY) minY = y;
                if (y > maxY) maxY = y;
            }
        }
    }

    // Add padding
    const pad = 10;
    minX = Math.max(0, minX - pad);
    minY = Math.max(0, minY - pad);
    maxX = Math.min(canvas.width - 1, maxX + pad);
    maxY = Math.min(canvas.height - 1, maxY + pad);

    const cropW = maxX - minX + 1;
    const cropH = maxY - minY + 1;

    if (cropW <= 0 || cropH <= 0) return canvas;

    const croppedCanvas = document.createElement('canvas');
    croppedCanvas.width = cropW;
    croppedCanvas.height = cropH;
    const croppedCtx = croppedCanvas.getContext('2d');
    croppedCtx.drawImage(canvas, minX, minY, cropW, cropH, 0, 0, cropW, cropH);

    return croppedCanvas;
}

async function saveSignaturePersistent() {
    const dataUrl = createTransparentSignature();
    const name = dom.signatureName.value.trim() || 'İmzam';

    try {
        const newSig = {
            id: 'sig_' + Date.now(),
            name: name,
            imageData: dataUrl
        };

        state.savedSignatures.push(newSig);
        localStorage.setItem('pdfriendly_signatures', JSON.stringify(state.savedSignatures));

        state.activeSignatureDataUrl = newSig.imageData;

        closeSignatureModal();
        dom.btnPlaceSignature.style.display = 'inline-flex';

        toast(`"${name}" imzası kaydedildi — "İmza At" ile belgeye yerleştirin`);
    } catch (err) {
        toast(err.message, 'error');
    }
}

// ============================================================
// Saved Signatures Panel
// ============================================================
function renderSavedSignatures() {
    dom.signaturesList.innerHTML = '';

    if (state.savedSignatures.length === 0) {
        dom.signaturesEmpty.style.display = 'block';
        return;
    }

    dom.signaturesEmpty.style.display = 'none';

    state.savedSignatures.forEach(sig => {
        const card = document.createElement('div');
        card.className = 'signature-card';
        card.innerHTML = `
            <div class="signature-card-preview">
                <img src="${sig.imageData}" alt="${sig.name}">
            </div>
            <div class="signature-card-name">${sig.name}</div>
            <div class="signature-card-actions">
                <button class="btn-secondary btn-sm sig-use-btn" data-id="${sig.id}">Yerleştir</button>
                <button class="btn-secondary btn-sm btn-danger sig-delete-btn" data-id="${sig.id}">Sil</button>
            </div>
        `;
        dom.signaturesList.appendChild(card);
    });

    // Event delegation
    dom.signaturesList.querySelectorAll('.sig-use-btn').forEach(btn => {
        btn.addEventListener('click', () => {
            const sig = state.savedSignatures.find(s => s.id === btn.dataset.id);
            if (sig) {
                state.activeSignatureDataUrl = sig.imageData;
                dom.signaturesPanel.style.display = 'none';

                if (!state.fabricCanvas) {
                    toast('Önce bir belge yükleyin', 'error');
                    return;
                }

                exitAllModes();
                state.signaturePlacementMode = true;
                dom.btnPlaceSignature.style.display = 'inline-flex';
                dom.btnPlaceSignature.classList.add('active');
                enterPlacementMode();
                toast(`"${sig.name}" seçildi — belge üzerine tıklayarak yerleştirin`);
            }
        });
    });

    dom.signaturesList.querySelectorAll('.sig-delete-btn').forEach(btn => {
        btn.addEventListener('click', async () => {
            const sigId = btn.dataset.id;
            try {
                state.savedSignatures = state.savedSignatures.filter(s => s.id !== sigId);
                localStorage.setItem('pdfriendly_signatures', JSON.stringify(state.savedSignatures));
                renderSavedSignatures();
                toast('İmza silindi');

                if (state.savedSignatures.length === 0) {
                    dom.btnPlaceSignature.style.display = 'none';
                }
            } catch (err) {
                toast('Silme hatası', 'error');
            }
        });
    });
}

async function loadSavedSignatures() {
    try {
        const stored = localStorage.getItem('pdfriendly_signatures');
        if (stored) {
            state.savedSignatures = JSON.parse(stored);
            if (state.savedSignatures.length > 0) {
                state.activeSignatureDataUrl = state.savedSignatures[state.savedSignatures.length - 1].imageData;
            }
        }
    } catch (err) {
        // Silent fail — signatures just won't load
    }
}

// ============================================================
// Text Tool
// ============================================================
function initTextTool() {
    dom.btnAddText.addEventListener('click', (e) => {
        e.preventDefault();
        e.stopPropagation();
        if (!state.fabricCanvas) return;

        if (state.textPlacementMode) {
            exitAllModes();
            return;
        }

        exitAllModes();
        state.textPlacementMode = true;
        dom.btnAddText.classList.add('active');
        enterPlacementMode();
        toast('Belge üzerinde bir dikdörtgen çizin — sol tuşa basılı tutup sürükleyin');
    });

    dom.btnBold.addEventListener('click', () => {
        dom.btnBold.classList.toggle('active');
        const active = state.fabricCanvas ? state.fabricCanvas.getActiveObject() : null;
        if (active && active.type === 'i-text') {
            active.set('fontWeight', dom.btnBold.classList.contains('active') ? 'bold' : 'normal');
            state.fabricCanvas.renderAll();
        }
    });

    const onFontSizeChange = () => {
        const active = state.fabricCanvas ? state.fabricCanvas.getActiveObject() : null;
        if (active && active.type === 'i-text') {
            active.set('fontSize', parseInt(dom.fontSize.value) || 16);
            state.fabricCanvas.renderAll();
        }
    };
    dom.fontSize.addEventListener('change', onFontSizeChange);
    dom.fontSize.addEventListener('input', onFontSizeChange);
}

// ============================================================
// Export / Download
// ============================================================
function initExport() {
    dom.btnDownload.addEventListener('click', exportDocument);
}

async function exportDocument() {
    if (!state.fileId || !state.pdfBytes) return;

    showLoading('Belge hazırlanıyor...');
    saveCurrentPageAnnotations();

    try {
        const { PDFDocument, rgb, StandardFonts } = PDFLib;
        // Slice ensures pdf-lib doesn't detach our original ArrayBuffer
        const pdfDoc = await PDFDocument.load(state.pdfBytes.slice(0), { ignoreEncryption: true });
        const pages = pdfDoc.getPages();
        const helveticaFont = await pdfDoc.embedFont(StandardFonts.Helvetica);
        const helveticaBold = await pdfDoc.embedFont(StandardFonts.HelveticaBold);

        for (let pageNum = 1; pageNum <= state.totalPages; pageNum++) {
            const json = state.pageAnnotations[pageNum];
            if (!json || !json.objects || json.objects.length === 0) continue;

            const page = pages[pageNum - 1];
            const { width, height } = page.getSize();

            const pdfjsPage = await state.pdfDoc.getPage(pageNum);
            const viewport = pdfjsPage.getViewport({ scale: state.scale });
            const canvasW = viewport.width;
            const canvasH = viewport.height;

            for (const obj of json.objects) {
                const scaleX = obj.scaleX || 1;
                const scaleY = obj.scaleY || 1;

                let rx = obj.left / canvasW;
                let ry = obj.top / canvasH;
                const rw = (obj.width * scaleX) / canvasW;
                const rh = (obj.height * scaleY) / canvasH;

                const pdfX = rx * width;
                const pdfW = rw * width;
                const pdfH = rh * height;
                const pdfY = height - (ry * height) - pdfH;

                if (obj.type === 'image' && obj.src) {
                    const imgData = obj.src.split(',')[1];
                    const imgBytes = Uint8Array.from(atob(imgData), c => c.charCodeAt(0));
                    let embeddedImg;
                    if (obj.src.includes('image/png') || obj.src.includes('image/jpeg')) {
                        embeddedImg = obj.src.includes('image/jpeg') ? await pdfDoc.embedJpg(imgBytes) : await pdfDoc.embedPng(imgBytes);
                    } else {
                        embeddedImg = await pdfDoc.embedPng(imgBytes);
                    }
                    page.drawImage(embeddedImg, { x: pdfX, y: pdfY, width: pdfW, height: pdfH });
                } else if (obj.type === 'i-text') {
                    const textStr = obj.text || '';
                    const fontSize = (obj.fontSize / state.scale);
                    const font = obj.fontWeight === 'bold' ? helveticaBold : helveticaFont;

                    let colorArr = [0, 0, 0];
                    if (obj.fill && obj.fill.startsWith('#')) {
                        const hs = obj.fill.replace('#', '');
                        colorArr = [parseInt(hs.substring(0, 2), 16) / 255, parseInt(hs.substring(2, 4), 16) / 255, parseInt(hs.substring(4, 6), 16) / 255];
                    }

                    const textY = height - (ry * height) - fontSize;
                    page.drawText(textStr, { x: pdfX, y: textY, size: fontSize, font: font, color: rgb(colorArr[0], colorArr[1], colorArr[2]) });
                } else if (obj.type === 'rect' || obj.type === 'line' || (obj.type === 'group' && obj._pdfriendlyType === 'arrow')) {
                    let fillOpts = undefined;
                    let strokeOpts = undefined;
                    let opacity = 1;
                    let borderWidth = 0;

                    const convertColor = (val) => {
                        if (!val || val === 'transparent') return undefined;
                        if (val.startsWith('#')) {
                            const hs = val.replace('#', '');
                            return rgb(parseInt(hs.substring(0, 2), 16) / 255, parseInt(hs.substring(2, 4), 16) / 255, parseInt(hs.substring(4, 6), 16) / 255);
                        }
                        if (val.startsWith('rgba')) {
                            const parts = val.replace('rgba(', '').replace(')', '').split(',');
                            opacity = parseFloat(parts[3] || 1);
                            return rgb(parseFloat(parts[0]) / 255, parseFloat(parts[1]) / 255, parseFloat(parts[2]) / 255);
                        }
                        return rgb(0, 0, 0);
                    };

                    fillOpts = convertColor(obj.fill);
                    strokeOpts = convertColor(obj.stroke);
                    borderWidth = (obj.strokeWidth || 0) / state.scale;

                    if (obj.type === 'line') {
                        const px1 = ((obj.x1 + obj.left) / canvasW) * width;
                        const py1 = height - (((obj.y1 + obj.top) / canvasH) * height);
                        const px2 = ((obj.x2 + obj.left) / canvasW) * width;
                        const py2 = height - (((obj.y2 + obj.top) / canvasH) * height);
                        page.drawLine({ start: { x: px1, y: py1 }, end: { x: px2, y: py2 }, thickness: borderWidth, color: strokeOpts || rgb(0, 0, 0) });
                    } else if (obj.type === 'rect' || obj._pdfriendlyType === 'highlight' || obj._pdfriendlyType === 'redact' || obj._pdfriendlyType === 'rectangle') {
                        if (obj._pdfriendlyType === 'highlight') { fillOpts = convertColor(obj.fill); strokeOpts = undefined; borderWidth = 0; }
                        else if (obj._pdfriendlyType === 'redact') { fillOpts = rgb(0, 0, 0); opacity = 1; strokeOpts = undefined; borderWidth = 0; }
                        else if (obj._pdfriendlyType === 'rectangle') { fillOpts = undefined; opacity = 1; strokeOpts = convertColor(obj.stroke) || rgb(1, 0, 0); borderWidth = (obj.strokeWidth || 2) / state.scale; }

                        page.drawRectangle({ x: pdfX, y: pdfY, width: pdfW, height: pdfH, color: fillOpts, borderColor: strokeOpts, borderWidth: borderWidth, opacity: opacity, borderOpacity: opacity });
                    } else if (obj.type === 'group' && obj._pdfriendlyType === 'arrow') {
                        page.drawLine({ start: { x: pdfX, y: pdfY + (pdfH / 2) }, end: { x: pdfX + pdfW, y: pdfY + (pdfH / 2) }, thickness: 2, color: rgb(1, 0, 0) });
                    }
                }
            }
        }

        const exportedBytes = await pdfDoc.save();
        state.pdfBytes = exportedBytes;
        await _saveRecentFileLocal(state.fileId, state.currentFilename, state.totalPages, state.pdfBytes);

        state.pageAnnotations = {};
        await loadPDF();
        exitAllModes();

        const blob = new Blob([exportedBytes], { type: 'application/pdf' });
        const downloadUrl = URL.createObjectURL(blob);
        const suggestedName = (state.currentFilename || 'belge.pdf').replace(/\.[^/.]+$/, "") + "_pdfriendly.pdf";

        if (window.showSaveFilePicker) {
            try {
                const handle = await window.showSaveFilePicker({ suggestedName: suggestedName, types: [{ description: 'PDF Belgesi', accept: { 'application/pdf': ['.pdf'] } }] });
                const writable = await handle.createWritable();
                await writable.write(blob);
                await writable.close();
                toast('Dosya başarıyla kaydedildi');
            } catch (err) {
                if (err.name !== 'AbortError') {
                    const link = document.createElement('a');
                    link.href = downloadUrl;
                    link.download = suggestedName;
                    link.click();
                }
            }
        } else {
            const link = document.createElement('a');
            link.href = downloadUrl;
            link.download = suggestedName;
            document.body.appendChild(link);
            link.click();
            document.body.removeChild(link);
            toast('İndirme başlatıldı');
        }

        setTimeout(() => URL.revokeObjectURL(downloadUrl), 10000);

    } catch (err) {
        console.error('Export error:', err);
        toast(err.message, 'error');
    } finally {
        hideLoading();
    }
}

// ============================================================
// Keyboard Shortcuts
// ============================================================
function initKeyboardShortcuts() {
    document.addEventListener('keydown', (e) => {
        if (!state.fileId || !state.fabricCanvas) return;

        // Undo: Ctrl+Z
        if (e.ctrlKey && e.key.toLowerCase() === 'z') {
            e.preventDefault();
            undo();
            return;
        }

        // Redo: Ctrl+Y or Ctrl+Shift+Z
        if ((e.ctrlKey && e.key.toLowerCase() === 'y') || (e.ctrlKey && e.shiftKey && e.key.toLowerCase() === 'z')) {
            e.preventDefault();
            redo();
            return;
        }

        // Signatures: Ctrl+1 through Ctrl+5
        if (e.ctrlKey) {
            const num = parseInt(e.key);
            if (num >= 1 && num <= 5) {
                e.preventDefault();
                placeSignatureByIndex(num - 1);
            }
        }
    });
}

function placeSignatureByIndex(index) {
    if (index < 0 || index >= state.savedSignatures.length) {
        toast(`${index + 1}. sırada kayıtlı imza yok`, 'error');
        return;
    }

    const sig = state.savedSignatures[index];
    state.activeSignatureDataUrl = sig.imageData;
    dom.signaturesPanel.style.display = 'none';

    exitAllModes();
    state.signaturePlacementMode = true;
    dom.btnPlaceSignature.style.display = 'inline-flex';
    dom.btnPlaceSignature.classList.add('active');
    enterPlacementMode();
    toast(`"${sig.name}" seçildi (Ctrl+${index + 1}) — belge üzerine tıklayarak yerleştirin`);
}

// ============================================================
// Markup Tools (Highlighter, Strikethrough, Underline)
// ============================================================
function activateDrawingTool(toolName, btn) {
    if (!state.fabricCanvas) return;
    if (state.activeTool === toolName) {
        exitAllModes();
        return;
    }
    exitAllModes();
    state.activeTool = toolName;
    btn.classList.add('active');
    enterPlacementMode();
}

function initMarkupTools() {
    dom.btnHighlight.addEventListener('click', (e) => {
        e.preventDefault();
        // Toggle highlighter — show color sub-menu
        if (state.activeTool === 'highlight') {
            exitAllModes();
            return;
        }
        exitAllModes();
        state.activeTool = 'highlight';
        dom.btnHighlight.classList.add('active');
        dom.highlightColors.style.display = 'flex';
        enterPlacementMode();
        toast('Vurgulayıcı aktif — belge üzerinde sürükleyin');
    });

    // Color swatches
    dom.highlightColors.querySelectorAll('.hl-swatch').forEach(swatch => {
        swatch.addEventListener('click', (e) => {
            e.stopPropagation();
            state.highlightColor = swatch.dataset.color;
            dom.highlightColors.querySelectorAll('.hl-swatch').forEach(s => s.classList.remove('active'));
            swatch.classList.add('active');
        });
    });
    // Set default active
    const defaultSwatch = dom.highlightColors.querySelector('.hl-swatch');
    if (defaultSwatch) defaultSwatch.classList.add('active');

    dom.btnStrikethrough.addEventListener('click', (e) => {
        e.preventDefault();
        activateDrawingTool('strikethrough', dom.btnStrikethrough);
        if (state.activeTool === 'strikethrough') toast('Üstü çizili aktif — bir alan sürükleyin');
    });

    dom.btnUnderline.addEventListener('click', (e) => {
        e.preventDefault();
        activateDrawingTool('underline', dom.btnUnderline);
        if (state.activeTool === 'underline') toast('Altı çizili aktif — bir alan sürükleyin');
    });
}

// ============================================================
// Shape Tools (Redact, Arrow, Rectangle)
// ============================================================
function initShapeTools() {
    dom.btnRedact.addEventListener('click', (e) => {
        e.preventDefault();
        activateDrawingTool('redact', dom.btnRedact);
        if (state.activeTool === 'redact') toast('Redaksiyon aktif — gizlenecek alanı sürükleyin');
    });

    dom.btnArrow.addEventListener('click', (e) => {
        e.preventDefault();
        activateDrawingTool('arrow', dom.btnArrow);
        if (state.activeTool === 'arrow') toast('Ok çizimi aktif — başlangıç noktasından sürükleyin');
    });

    dom.btnRectangle.addEventListener('click', (e) => {
        e.preventDefault();
        activateDrawingTool('rectangle', dom.btnRectangle);
        if (state.activeTool === 'rectangle') toast('Dikdörtgen çerçeve aktif — bir alan sürükleyin');
    });
}

// ============================================================
// Image Insert
// ============================================================
function initImageTool() {
    dom.btnInsertImage.addEventListener('click', (e) => {
        e.preventDefault();
        if (!state.fabricCanvas) return;
        exitAllModes();
        dom.imageInput.click();
    });

    dom.imageInput.addEventListener('change', () => {
        const file = dom.imageInput.files[0];
        if (!file) return;
        if (!file.type.startsWith('image/')) {
            toast('Yalnızca resim dosyaları desteklenir', 'error');
            return;
        }

        const reader = new FileReader();
        reader.onload = (ev) => {
            fabric.Image.fromURL(ev.target.result, (img) => {
                // Scale to reasonable size if too large
                const maxDim = 300;
                if (img.width > maxDim || img.height > maxDim) {
                    const scaleFactor = maxDim / Math.max(img.width, img.height);
                    img.scale(scaleFactor);
                }

                img.set({
                    left: 50,
                    top: 50,
                    cornerColor: '#6C63FF',
                    cornerStrokeColor: '#6C63FF',
                    borderColor: '#6C63FF',
                    cornerSize: 10,
                    transparentCorners: false,
                    cornerStyle: 'circle',
                });

                state.fabricCanvas.add(img);
                state.fabricCanvas.setActiveObject(img);
                state.fabricCanvas.renderAll();
                pushToHistory();
                toast('Resim eklendi — sürükleyip boyutlandırabilirsiniz');
            });
        };
        reader.readAsDataURL(file);
        dom.imageInput.value = ''; // Reset so same file can be re-selected
    });
}

// ============================================================
// Page Management (Rotate, Delete)
// ============================================================
function initPageManagement() {
    // Undo button
    if (dom.btnUndo) {
        dom.btnUndo.addEventListener('click', (e) => {
            e.preventDefault();
            undo();
        });
    }

    if (dom.btnRedo) {
        dom.btnRedo.addEventListener('click', (e) => {
            e.preventDefault();
            redo();
        });
    }

    dom.btnRotatePage.addEventListener('click', async () => {
        if (!state.fileId || !state.pdfBytes) return;

        // Save existing annotations BEFORE rotating so we can transform them
        saveCurrentPageAnnotations();
        const currentAnns = state.pageAnnotations[state.currentPage];

        try {
            const { PDFDocument, degrees } = PDFLib;
            const pdfDoc = await PDFDocument.load(state.pdfBytes.slice(0), { ignoreEncryption: true });
            const page = pdfDoc.getPages()[state.currentPage - 1];

            const currentRotation = page.getRotation().angle;
            page.setRotation(degrees((currentRotation + 90) % 360));

            state.pdfBytes = await pdfDoc.save();
            await _saveRecentFileLocal(state.fileId, state.currentFilename, state.totalPages, state.pdfBytes);

            // Transform existing objects if they exist
            if (currentAnns && currentAnns.objects && currentAnns.objects.length > 0) {
                // We need the current canvas dimensions to transform
                // (x, y) -> (h - y - obj_h, x) for 90 deg clockwise
                const w = state.fabricCanvas.width;
                const h = state.fabricCanvas.height;

                currentAnns.objects.forEach(obj => {
                    const oldX = obj.left;
                    const oldY = obj.top;
                    const objW = (obj.width * (obj.scaleX || 1));
                    const objH = (obj.height * (obj.scaleY || 1));

                    obj.left = h - oldY - objH;
                    obj.top = oldX;
                    obj.angle = (obj.angle || 0) + 90;
                });
                state.pageAnnotations[state.currentPage] = currentAnns;
            }

            // Reload PDF from scratch
            await loadPDF(true); // SKIP SAVE to keep our transformed annotations in state.pageAnnotations
            toast('Sayfa 90° döndürüldü ve işaretlemeler korundu');
        } catch (err) {
            toast(err.message, 'error');
        } finally {
            hideLoading();
        }
    });

    dom.btnDeletePage.addEventListener('click', async () => {
        if (!state.fileId || !state.pdfBytes) return;
        if (state.totalPages <= 1) {
            toast('Son sayfa silinemez', 'error');
            return;
        }
        if (!confirm(`Sayfa ${state.currentPage} silinecek. Bu işlem geri alınamaz. Emin misiniz?`)) {
            return;
        }
        try {
            const { PDFDocument } = PDFLib;
            const pdfDoc = await PDFDocument.load(state.pdfBytes.slice(0), { ignoreEncryption: true });
            pdfDoc.removePage(state.currentPage - 1);

            state.pdfBytes = await pdfDoc.save();
            state.totalPages = pdfDoc.getPageCount();
            dom.totalPages.textContent = state.totalPages;

            await _saveRecentFileLocal(state.fileId, state.currentFilename, state.totalPages, state.pdfBytes);

            // Remove annotations for the deleted page and shift subsequent ones
            const oldAnnotations = { ...state.pageAnnotations };
            state.pageAnnotations = {};
            for (const [key, val] of Object.entries(oldAnnotations)) {
                const pageNum = parseInt(key);
                if (pageNum < state.currentPage) {
                    state.pageAnnotations[pageNum] = val;
                } else if (pageNum > state.currentPage) {
                    state.pageAnnotations[pageNum - 1] = val;
                }
            }
            // Adjust current page if needed
            if (state.currentPage > state.totalPages) {
                state.currentPage = state.totalPages;
            }
            // Reload PDF
            await loadPDF(true);
            toast('Sayfa silindi');
        } catch (err) {
            toast(err.message, 'error');
        } finally {
            hideLoading();
        }
    });
}

// ============================================================
// Init
// ============================================================
document.addEventListener('DOMContentLoaded', async () => {
    console.log('PDFriendly v9 loaded');
    initUpload();
    initPageNav();
    initSignaturePad();
    initTextTool();
    initMarkupTools();
    initShapeTools();
    initImageTool();
    initPageManagement();
    initExport();
    initKeyboardShortcuts();

    // Load saved signatures on startup
    await loadSavedSignatures();

    // Load recent files for home screen
    await loadRecentFiles();
});
