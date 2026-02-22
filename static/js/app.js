/**
 * PDFriendly — Belge İmzalama ve Düzenleme
 * v6: İmleç düzeltmesi, indirme düzeltmesi
 */

// ============================================================
// State
// ============================================================
const state = {
    fileId: null,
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
};

// ============================================================
// DOM References
// ============================================================
const $ = (sel) => document.querySelector(sel);
const dom = {
    uploadZone: $('#uploadZone'),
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
    // Saved signatures panel
    signaturesPanel: $('#signaturesPanel'),
    signaturesList: $('#signaturesList'),
    signaturesEmpty: $('#signaturesEmpty'),
    btnCloseSigPanel: $('#btnCloseSigPanel'),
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
    dom.btnAddText.classList.remove('active');
    if (dom.btnPlaceSignature) dom.btnPlaceSignature.classList.remove('active');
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
    const card = dom.uploadZone.querySelector('.upload-card');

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
}

async function uploadFile(file) {
    const ext = file.name.split('.').pop().toLowerCase();
    if (!['pdf', 'docx'].includes(ext)) {
        toast('Yalnızca PDF ve DOCX dosyaları desteklenir', 'error');
        return;
    }

    showLoading(ext === 'docx' ? 'DOCX → PDF dönüştürülüyor...' : 'PDF yükleniyor...');

    const formData = new FormData();
    formData.append('file', file);

    try {
        const res = await fetch('/api/upload', { method: 'POST', body: formData });
        if (!res.ok) {
            const err = await res.json();
            throw new Error(err.detail || 'Yükleme hatası');
        }
        const data = await res.json();
        state.fileId = data.file_id;
        state.totalPages = data.page_count;
        state.originalExtension = data.original_extension;
        state.currentPage = 1;
        state.pageAnnotations = {};

        await loadPDF();

        dom.uploadZone.style.display = 'none';
        dom.editorArea.style.display = 'flex';
        dom.toolbarActions.style.display = 'flex';
        dom.btnDownload.style.display = 'inline-flex';
        dom.totalPages.textContent = state.totalPages;
        dom.currentPage.textContent = state.currentPage;

        // Show place signature button if there are saved signatures
        if (state.savedSignatures.length > 0) {
            dom.btnPlaceSignature.style.display = 'inline-flex';
        }

        toast('Belge başarıyla yüklendi');
    } catch (err) {
        toast(err.message, 'error');
    } finally {
        hideLoading();
    }
}

// ============================================================
// PDF Rendering
// ============================================================
async function loadPDF() {
    const url = `/api/pdf/${state.fileId}`;
    state.pdfDoc = await pdfjsLib.getDocument(url).promise;
    await renderPage(state.currentPage);
}

async function renderPage(pageNum) {
    saveCurrentPageAnnotations();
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
}

function onMouseMove(opt) {
    if (!state.isDrawingRect || !state.tempRect) return;

    const pointer = state.fabricCanvas.getPointer(opt.e);
    const left = Math.min(state.rectStartX, pointer.x);
    const top = Math.min(state.rectStartY, pointer.y);
    const width = Math.abs(pointer.x - state.rectStartX);
    const height = Math.abs(pointer.y - state.rectStartY);

    state.tempRect.set({ left, top, width, height });
    state.fabricCanvas.renderAll();
}

function onMouseUp(opt) {
    if (!state.isDrawingRect || !state.tempRect) return;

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
    const json = state.fabricCanvas.toJSON(['type', 'src']);
    state.pageAnnotations[state.currentPage] = json;
}

function restorePageAnnotations(pageNum) {
    if (!state.fabricCanvas) return;
    const json = state.pageAnnotations[pageNum];
    if (json) {
        state.fabricCanvas.loadFromJSON(json, () => {
            state.fabricCanvas.renderAll();
        });
    }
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
    ctx.strokeStyle = '#000000';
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
        const res = await fetch('/api/signatures', {
            method: 'POST',
            headers: { 'Content-Type': 'application/json' },
            body: JSON.stringify({ name, imageData: dataUrl }),
        });
        if (!res.ok) throw new Error('Kaydetme hatası');

        const newSig = await res.json();
        state.savedSignatures.push(newSig);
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
                await fetch(`/api/signatures/${sigId}`, { method: 'DELETE' });
                state.savedSignatures = state.savedSignatures.filter(s => s.id !== sigId);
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
        const res = await fetch('/api/signatures');
        if (res.ok) {
            state.savedSignatures = await res.json();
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
    if (!state.fileId) return;

    showLoading('Belge hazırlanıyor...');
    saveCurrentPageAnnotations();

    const annotations = [];

    for (let pageNum = 1; pageNum <= state.totalPages; pageNum++) {
        const json = state.pageAnnotations[pageNum];
        if (!json || !json.objects || json.objects.length === 0) continue;

        const page = await state.pdfDoc.getPage(pageNum);
        const viewport = page.getViewport({ scale: state.scale });
        const canvasW = viewport.width;
        const canvasH = viewport.height;

        for (const obj of json.objects) {
            if (obj.type === 'image') {
                const scaleX = obj.scaleX || 1;
                const scaleY = obj.scaleY || 1;
                const w = (obj.width || 200) * scaleX;
                const h = (obj.height || 100) * scaleY;

                annotations.push({
                    type: 'image',
                    page: pageNum - 1,
                    x: obj.left / canvasW,
                    y: obj.top / canvasH,
                    width: w / canvasW,
                    height: h / canvasH,
                    imageData: obj.src ? obj.src.split(',')[1] : null,
                });
            } else if (obj.type === 'i-text') {
                annotations.push({
                    type: 'text',
                    page: pageNum - 1,
                    x: obj.left / canvasW,
                    y: obj.top / canvasH,
                    width: (obj.width || 100) / canvasW,
                    height: (obj.height || 30) / canvasH,
                    text: obj.text || '',
                    fontSize: (obj.fontSize || 16) / state.scale,
                    fontWeight: obj.fontWeight || 'normal',
                    color: obj.fill || '#000000',
                });
            }
        }
    }

    try {
        const res = await fetch('/api/export', {
            method: 'POST',
            headers: { 'Content-Type': 'application/json' },
            body: JSON.stringify({
                file_id: state.fileId,
                annotations,
                original_extension: state.originalExtension,
            }),
        });

        if (!res.ok) {
            const err = await res.json();
            throw new Error(err.detail || 'Export hatası');
        }

        const data = await res.json();
        const exportId = data.export_id;

        if (!exportId) {
            throw new Error('Export ID alınamadı');
        }

        // Open the download URL — triggers native Save As dialog
        window.open(`/api/download/${exportId}`, '_blank');

        toast('Belge indirme başlatıldı');
    } catch (err) {
        console.error('Export error:', err);
        toast(err.message, 'error');
    } finally {
        hideLoading();
    }
}

// ============================================================
// Init
// ============================================================
document.addEventListener('DOMContentLoaded', async () => {
    console.log('PDFriendly v6 loaded');
    initUpload();
    initPageNav();
    initSignaturePad();
    initTextTool();
    initExport();

    // Load saved signatures on startup
    await loadSavedSignatures();
});
