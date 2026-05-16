// src/print.ts
// Import direct depuis le build ESM fourni pour le runtime extension.
// @ts-ignore - le module .mjs est copiÃ© dans dist au build.
import * as pdfjsLib from "./pdf.min.mjs";
pdfjsLib.GlobalWorkerOptions.workerSrc = chrome.runtime.getURL("dist/pdf.worker.min.mjs");
const DEFAULT_GRID_SIZE = 4;
const COLISSIMO_GRID_SIZE = 3;
// Base scale (affiné avec le devicePixelRatio pour limiter le flou).
const PDF_SCALE = 2.0;
// Crop Mondial Relay séparé (on coupe la pub verticale, mais on garde plus de hauteur utile).
const MR_CROP_START_RATIO = 0.55; // 0 = top, 1 = bottom
const MR_CROP_END_RATIO = 0.98; // 0 = top, 1 = bottom
const MR_CROP_X_START_RATIO = 0.06; // 0 = left, 1 = right
const MR_CROP_X_END_RATIO = 0.94; // 0 = left, 1 = right
const STORAGE_KEY = "labelsToPrint";
const FALLBACK_NOTE = "(sans description)";
const WHITE_LUMA_THRESHOLD = 242;
const DARK_LUMA_THRESHOLD = 175;
function getRequiredElement(id) {
    const el = document.getElementById(id);
    if (!el)
        throw new Error(`Element #${id} introuvable`);
    return el;
}
const pages = getRequiredElement("pages");
const printButton = getRequiredElement("printButton");
function formatPrintTimestamp(date = new Date()) {
    const pad = (value) => String(value).padStart(2, "0");
    return [
        date.getFullYear(),
        pad(date.getMonth() + 1),
        pad(date.getDate())
    ].join("-") + "_" + [
        pad(date.getHours()),
        pad(date.getMinutes()),
        pad(date.getSeconds())
    ].join("-");
}
function setPrintDocumentTitle() {
    document.title = `bons-a4-${formatPrintTimestamp()}`;
}
function dataUrlToArrayBuffer(dataUrl) {
    const base64 = dataUrl.split(",")[1];
    const binaryString = atob(base64);
    const len = binaryString.length;
    const bytes = new Uint8Array(len);
    for (let i = 0; i < len; i++)
        bytes[i] = binaryString.charCodeAt(i);
    return bytes.buffer;
}
async function fetchPdfArrayBuffer(source) {
    if (source.startsWith("data:"))
        return dataUrlToArrayBuffer(source);
    const resp = await fetch(source);
    if (!resp.ok)
        throw new Error("Impossible de recuperer le PDF");
    return resp.arrayBuffer();
}
function getLuma(data, index) {
    return data[index] * 0.299 + data[index + 1] * 0.587 + data[index + 2] * 0.114;
}
function isInk(data, index, threshold = WHITE_LUMA_THRESHOLD) {
    return data[index + 3] > 16 && getLuma(data, index) < threshold;
}
function clampRect(rect, canvas) {
    const x = Math.max(0, Math.min(canvas.width - 1, Math.floor(rect.x)));
    const y = Math.max(0, Math.min(canvas.height - 1, Math.floor(rect.y)));
    const right = Math.max(x + 1, Math.min(canvas.width, Math.ceil(rect.x + rect.width)));
    const bottom = Math.max(y + 1, Math.min(canvas.height, Math.ceil(rect.y + rect.height)));
    return {
        x,
        y,
        width: right - x,
        height: bottom - y
    };
}
function expandRect(rect, paddingX, paddingY) {
    const yPadding = paddingY ?? paddingX;
    return {
        x: rect.x - paddingX,
        y: rect.y - yPadding,
        width: rect.width + paddingX * 2,
        height: rect.height + yPadding * 2
    };
}
function unionRects(rects) {
    if (rects.length === 0)
        return undefined;
    let left = rects[0].x;
    let top = rects[0].y;
    let right = rects[0].x + rects[0].width;
    let bottom = rects[0].y + rects[0].height;
    for (const rect of rects.slice(1)) {
        left = Math.min(left, rect.x);
        top = Math.min(top, rect.y);
        right = Math.max(right, rect.x + rect.width);
        bottom = Math.max(bottom, rect.y + rect.height);
    }
    return {
        x: left,
        y: top,
        width: right - left,
        height: bottom - top
    };
}
function intersects(a, b) {
    return a.x < b.x + b.width &&
        a.x + a.width > b.x &&
        a.y < b.y + b.height &&
        a.y + a.height > b.y;
}
function normalizeText(value) {
    return value
        .normalize("NFD")
        .replace(/[\u0300-\u036f]/g, "")
        .toLowerCase();
}
function detectInkBounds(canvas) {
    const ctx = canvas.getContext("2d");
    if (!ctx)
        return undefined;
    const { width, height } = canvas;
    const pixels = ctx.getImageData(0, 0, width, height).data;
    let left = width;
    let top = height;
    let right = 0;
    let bottom = 0;
    const step = Math.max(1, Math.floor(Math.max(width, height) / 900));
    for (let y = 0; y < height; y += step) {
        for (let x = 0; x < width; x += step) {
            const index = (y * width + x) * 4;
            if (!isInk(pixels, index))
                continue;
            left = Math.min(left, x);
            top = Math.min(top, y);
            right = Math.max(right, x);
            bottom = Math.max(bottom, y);
        }
    }
    if (left >= right || top >= bottom)
        return undefined;
    return { x: left, y: top, width: right - left, height: bottom - top };
}
function detectInkBoundsInArea(canvas, area) {
    const ctx = canvas.getContext("2d");
    if (!ctx)
        return undefined;
    const bounds = clampRect(area, canvas);
    const { width, height } = canvas;
    const pixels = ctx.getImageData(0, 0, width, height).data;
    let left = bounds.x + bounds.width;
    let top = bounds.y + bounds.height;
    let right = bounds.x;
    let bottom = bounds.y;
    const step = Math.max(1, Math.floor(Math.max(bounds.width, bounds.height) / 900));
    for (let y = bounds.y; y < bounds.y + bounds.height; y += step) {
        for (let x = bounds.x; x < bounds.x + bounds.width; x += step) {
            const index = (y * width + x) * 4;
            if (!isInk(pixels, index))
                continue;
            left = Math.min(left, x);
            top = Math.min(top, y);
            right = Math.max(right, x);
            bottom = Math.max(bottom, y);
        }
    }
    if (left >= right || top >= bottom)
        return undefined;
    return { x: left, y: top, width: right - left, height: bottom - top };
}
function detectBarcodeRect(canvas) {
    const ctx = canvas.getContext("2d");
    if (!ctx)
        return undefined;
    const { width, height } = canvas;
    const pixels = ctx.getImageData(0, 0, width, height).data;
    const rowStep = Math.max(1, Math.floor(height / 1400));
    const colStep = Math.max(1, Math.floor(width / 1000));
    const bands = [];
    let current;
    for (let y = 0; y < height; y += rowStep) {
        let transitions = 0;
        let darkPixels = 0;
        let minX = width;
        let maxX = 0;
        let previousDark = false;
        let hasPrevious = false;
        for (let x = 0; x < width; x += colStep) {
            const index = (y * width + x) * 4;
            const dark = isInk(pixels, index, DARK_LUMA_THRESHOLD);
            if (dark) {
                darkPixels++;
                minX = Math.min(minX, x);
                maxX = Math.max(maxX, x);
            }
            if (hasPrevious && dark !== previousDark)
                transitions++;
            previousDark = dark;
            hasPrevious = true;
        }
        const sampledCols = Math.ceil(width / colStep);
        const hasBarcodeLikePattern = transitions > sampledCols * 0.08 &&
            darkPixels > sampledCols * 0.04 &&
            maxX - minX > width * 0.12;
        if (hasBarcodeLikePattern) {
            if (!current) {
                current = { x: minX, y, width: maxX - minX, height: rowStep, score: transitions, rows: 1 };
            }
            else {
                const right = Math.max(current.x + current.width, maxX);
                current.x = Math.min(current.x, minX);
                current.width = right - current.x;
                current.height = y + rowStep - current.y;
                current.score += transitions;
                current.rows++;
            }
        }
        else if (current) {
            if (current.rows * rowStep > height * 0.015)
                bands.push(current);
            current = undefined;
        }
    }
    if (current && current.rows * rowStep > height * 0.015)
        bands.push(current);
    if (bands.length === 0)
        return undefined;
    bands.sort((a, b) => b.score * b.height - a.score * a.height);
    return expandRect(bands[0], width * 0.025, height * 0.02);
}
function detectLongLineRects(canvas) {
    const ctx = canvas.getContext("2d");
    if (!ctx)
        return [];
    const { width, height } = canvas;
    const pixels = ctx.getImageData(0, 0, width, height).data;
    const rects = [];
    const rowStep = Math.max(1, Math.floor(height / 1400));
    const colStep = Math.max(1, Math.floor(width / 1000));
    let rowGroup;
    for (let y = 0; y < height; y += rowStep) {
        let darkPixels = 0;
        let minX = width;
        let maxX = 0;
        for (let x = 0; x < width; x += colStep) {
            const index = (y * width + x) * 4;
            if (!isInk(pixels, index, DARK_LUMA_THRESHOLD))
                continue;
            darkPixels++;
            minX = Math.min(minX, x);
            maxX = Math.max(maxX, x);
        }
        const sampledCols = Math.ceil(width / colStep);
        const isLongLine = darkPixels > sampledCols * 0.35 && maxX - minX > width * 0.3;
        if (isLongLine) {
            if (!rowGroup)
                rowGroup = { x: minX, y, width: maxX - minX, height: rowStep };
            else {
                const right = Math.max(rowGroup.x + rowGroup.width, maxX);
                rowGroup.x = Math.min(rowGroup.x, minX);
                rowGroup.width = right - rowGroup.x;
                rowGroup.height = y + rowStep - rowGroup.y;
            }
        }
        else if (rowGroup) {
            rects.push(rowGroup);
            rowGroup = undefined;
        }
    }
    if (rowGroup)
        rects.push(rowGroup);
    let colGroup;
    for (let x = 0; x < width; x += colStep) {
        let darkPixels = 0;
        let minY = height;
        let maxY = 0;
        for (let y = 0; y < height; y += rowStep) {
            const index = (y * width + x) * 4;
            if (!isInk(pixels, index, DARK_LUMA_THRESHOLD))
                continue;
            darkPixels++;
            minY = Math.min(minY, y);
            maxY = Math.max(maxY, y);
        }
        const sampledRows = Math.ceil(height / rowStep);
        const isLongLine = darkPixels > sampledRows * 0.18 && maxY - minY > height * 0.14;
        if (isLongLine) {
            if (!colGroup)
                colGroup = { x, y: minY, width: colStep, height: maxY - minY };
            else {
                const bottom = Math.max(colGroup.y + colGroup.height, maxY);
                colGroup.y = Math.min(colGroup.y, minY);
                colGroup.height = bottom - colGroup.y;
                colGroup.width = x + colStep - colGroup.x;
            }
        }
        else if (colGroup) {
            rects.push(colGroup);
            colGroup = undefined;
        }
    }
    if (colGroup)
        rects.push(colGroup);
    return rects;
}
async function detectTextAnchorRect(page, viewport) {
    const textContent = await page.getTextContent();
    const senderRects = [];
    const recipientRects = [];
    const fallbackRects = [];
    const textRects = [];
    for (const item of textContent.items ?? []) {
        const value = normalizeText(String(item.str ?? ""));
        if (!Array.isArray(item.transform))
            continue;
        const x = Number(item.transform[4]);
        const y = Number(item.transform[5]);
        const itemWidth = Number(item.width ?? 0);
        const itemHeight = Number(item.height ?? 8);
        const pdfRect = [x, y, x + Math.max(itemWidth, 1), y + Math.max(itemHeight, 8)];
        const converted = viewport.convertToViewportRectangle(pdfRect);
        const left = Math.min(converted[0], converted[2]);
        const top = Math.min(converted[1], converted[3]);
        const right = Math.max(converted[0], converted[2]);
        const bottom = Math.max(converted[1], converted[3]);
        const rect = { x: left, y: top, width: right - left, height: bottom - top };
        textRects.push(rect);
        if (value.includes("exped") || value.includes("sender")) {
            senderRects.push(rect);
            fallbackRects.push(rect);
        }
        else if (value === "destinataire" || value.includes("recipient") || value.includes("recep") || value.includes("recev")) {
            recipientRects.push(rect);
            fallbackRects.push(rect);
        }
    }
    let bestPair;
    for (const sender of senderRects) {
        const senderCenterX = sender.x + sender.width / 2;
        const senderCenterY = sender.y + sender.height / 2;
        for (const recipient of recipientRects) {
            const recipientCenterX = recipient.x + recipient.width / 2;
            const recipientCenterY = recipient.y + recipient.height / 2;
            const verticalDistance = recipientCenterY - senderCenterY;
            const horizontalDistance = Math.abs(recipientCenterX - senderCenterX);
            const isMainBlockPair = verticalDistance > viewport.height * 0.015 &&
                verticalDistance < viewport.height * 0.18 &&
                horizontalDistance < viewport.width * 0.16;
            if (!isMainBlockPair)
                continue;
            const pairRect = unionRects([sender, recipient]);
            const score = pairRect.x + horizontalDistance + Math.abs(verticalDistance - viewport.height * 0.07);
            if (!bestPair || score < bestPair.score)
                bestPair = { rect: pairRect, score };
        }
    }
    if (bestPair) {
        const searchArea = {
            x: Math.max(0, bestPair.rect.x - viewport.width * 0.08),
            y: Math.max(0, bestPair.rect.y - viewport.height * 0.05),
            width: viewport.width * 0.55,
            height: viewport.height * 0.36
        };
        const mainBlockText = textRects.filter((rect) => intersects(rect, searchArea));
        return unionRects(mainBlockText) ?? bestPair.rect;
    }
    return unionRects(fallbackRects);
}
async function detectColissimoLabelRect(page, viewport) {
    const textContent = await page.getTextContent();
    const labelRects = [];
    let hasColissimoMarker = false;
    for (const item of textContent.items ?? []) {
        const value = normalizeText(String(item.str ?? ""));
        if (!Array.isArray(item.transform))
            continue;
        if (value.includes("colissimo") ||
            value.includes("fr-col") ||
            value.includes("la poste")) {
            hasColissimoMarker = true;
        }
        const x = Number(item.transform[4]);
        const y = Number(item.transform[5]);
        const itemWidth = Number(item.width ?? 0);
        const itemHeight = Number(item.height ?? 8);
        const pdfRect = [x, y, x + Math.max(itemWidth, 1), y + Math.max(itemHeight, 8)];
        const converted = viewport.convertToViewportRectangle(pdfRect);
        const left = Math.min(converted[0], converted[2]);
        const top = Math.min(converted[1], converted[3]);
        const right = Math.max(converted[0], converted[2]);
        const bottom = Math.max(converted[1], converted[3]);
        const rect = { x: left, y: top, width: right - left, height: bottom - top };
        const centerX = rect.x + rect.width / 2;
        const centerY = rect.y + rect.height / 2;
        const isLeftLabelText = centerX < viewport.width * 0.47 &&
            centerY > viewport.height * 0.06 &&
            centerY < viewport.height * 0.9;
        if (isLeftLabelText)
            labelRects.push(rect);
    }
    if (!hasColissimoMarker || labelRects.length === 0)
        return undefined;
    return unionRects(labelRects);
}
async function detectChronopostLabelRect(page, viewport) {
    const textContent = await page.getTextContent();
    const labelRects = [];
    let hasChronopostMarker = false;
    for (const item of textContent.items ?? []) {
        const value = normalizeText(String(item.str ?? ""));
        if (!Array.isArray(item.transform))
            continue;
        if (value.includes("chronopost") ||
            value.includes("shop2shop") ||
            value.includes("fr-chr")) {
            hasChronopostMarker = true;
        }
        const x = Number(item.transform[4]);
        const y = Number(item.transform[5]);
        const itemWidth = Number(item.width ?? 0);
        const itemHeight = Number(item.height ?? 8);
        const pdfRect = [x, y, x + Math.max(itemWidth, 1), y + Math.max(itemHeight, 8)];
        const converted = viewport.convertToViewportRectangle(pdfRect);
        const left = Math.min(converted[0], converted[2]);
        const top = Math.min(converted[1], converted[3]);
        const right = Math.max(converted[0], converted[2]);
        const bottom = Math.max(converted[1], converted[3]);
        const rect = { x: left, y: top, width: right - left, height: bottom - top };
        const centerX = rect.x + rect.width / 2;
        const centerY = rect.y + rect.height / 2;
        const isRightLabelText = centerX > viewport.width * 0.56 &&
            centerY > viewport.height * 0.05 &&
            centerY < viewport.height * 0.86;
        if (isRightLabelText)
            labelRects.push(rect);
    }
    if (!hasChronopostMarker || labelRects.length === 0)
        return undefined;
    return unionRects(labelRects);
}
function buildFallbackCrop(canvas, isColissimo) {
    const rect = {
        x: canvas.width * (isColissimo ? 0 : MR_CROP_X_START_RATIO),
        y: canvas.height * (isColissimo ? 0 : MR_CROP_START_RATIO),
        width: canvas.width * (isColissimo ? 0.5 : (MR_CROP_X_END_RATIO - MR_CROP_X_START_RATIO)),
        height: canvas.height * (isColissimo ? 1 : (MR_CROP_END_RATIO - MR_CROP_START_RATIO))
    };
    return {
        rect: clampRect(rect, canvas),
        rotate: !isColissimo
    };
}
function buildChronopostCrop(canvas, labelRect, barcodeRect) {
    const rightVisualBounds = detectInkBoundsInArea(canvas, {
        x: canvas.width * 0.56,
        y: 0,
        width: canvas.width * 0.44,
        height: canvas.height * 0.86
    });
    const labelRects = [rightVisualBounds ?? labelRect];
    if (barcodeRect) {
        const barcodeCenterX = barcodeRect.x + barcodeRect.width / 2;
        if (barcodeCenterX > canvas.width * 0.56)
            labelRects.push(barcodeRect);
    }
    const source = unionRects(labelRects);
    const padded = expandRect(source, Math.max(canvas.width * 0.01, 8), Math.max(canvas.height * 0.015, 8));
    const bottomLimit = canvas.height * 0.86;
    const limited = {
        x: padded.x,
        y: padded.y,
        width: padded.width,
        height: Math.min(padded.y + padded.height, bottomLimit) - padded.y
    };
    return {
        rect: clampRect(limited, canvas),
        rotate: false
    };
}
function buildColissimoCrop(canvas, labelRect, barcodeRect) {
    const leftVisualBounds = detectInkBoundsInArea(canvas, {
        x: 0,
        y: 0,
        width: canvas.width * 0.49,
        height: canvas.height
    });
    const labelRects = [leftVisualBounds ?? labelRect];
    if (barcodeRect) {
        const barcodeCenterX = barcodeRect.x + barcodeRect.width / 2;
        if (barcodeCenterX < canvas.width * 0.5)
            labelRects.push(barcodeRect);
    }
    const source = unionRects(labelRects);
    const padded = expandRect(source, Math.max(canvas.width * 0.01, 8), Math.max(canvas.height * 0.015, 8));
    const rightLimit = canvas.width * 0.49;
    const limited = {
        x: padded.x,
        y: padded.y,
        width: Math.min(padded.x + padded.width, rightLimit) - padded.x,
        height: padded.height
    };
    return {
        rect: clampRect(limited, canvas),
        rotate: false
    };
}
function buildAutoCrop(canvas, isColissimo, barcodeRect, textAnchorRect) {
    const lineRects = detectLongLineRects(canvas);
    const anchors = [barcodeRect, textAnchorRect].filter((rect) => Boolean(rect));
    const inkBounds = detectInkBounds(canvas);
    if (anchors.length === 0) {
        if (!inkBounds)
            return buildFallbackCrop(canvas, isColissimo);
        const paddedInk = expandRect(inkBounds, Math.max(canvas.width * 0.025, 12), Math.max(canvas.height * 0.025, 12));
        const rect = clampRect(paddedInk, canvas);
        return { rect, rotate: !isColissimo && rect.width > rect.height * 1.15 };
    }
    const anchorArea = unionRects(anchors);
    const nearbyArea = expandRect(anchorArea, Math.max(canvas.width * 0.18, 40), Math.max(canvas.height * 0.18, 40));
    const usefulLines = lineRects.filter((line) => intersects(line, nearbyArea));
    const cropSource = unionRects([...anchors, ...usefulLines]) ?? anchorArea;
    const paddedCrop = expandRect(cropSource, Math.max(canvas.width * 0.02, 12), Math.max(canvas.height * 0.025, 16));
    const rect = clampRect(paddedCrop, canvas);
    if (rect.width < canvas.width * 0.18 || rect.height < canvas.height * 0.12) {
        return buildFallbackCrop(canvas, isColissimo);
    }
    return {
        rect,
        rotate: !isColissimo && rect.width > rect.height * 1.15
    };
}
async function renderLabelToImage(label) {
    const data = await fetchPdfArrayBuffer(label.pdfSource);
    const pdf = await pdfjsLib.getDocument({ data }).promise;
    const page = await pdf.getPage(1);
    const dpr = window.devicePixelRatio || 1;
    const baseViewport = page.getViewport({ scale: 1 });
    const ratio = baseViewport.width / baseViewport.height;
    const autoColissimo = ratio > 1.2;
    const isColissimo = Boolean(label.isColissimo ?? autoColissimo);
    const viewport = page.getViewport({ scale: PDF_SCALE * dpr });
    const fullCanvas = document.createElement("canvas");
    const fullCtx = fullCanvas.getContext("2d");
    fullCanvas.width = viewport.width;
    fullCanvas.height = viewport.height;
    await page.render({
        canvasContext: fullCtx,
        viewport,
        canvas: fullCanvas
    }).promise;
    const [barcodeRect, textAnchorRect, colissimoLabelRect, chronopostLabelRect] = await Promise.all([
        Promise.resolve(detectBarcodeRect(fullCanvas)),
        detectTextAnchorRect(page, viewport).catch(() => undefined),
        isColissimo ? detectColissimoLabelRect(page, viewport).catch(() => undefined) : Promise.resolve(undefined),
        isColissimo ? detectChronopostLabelRect(page, viewport).catch(() => undefined) : Promise.resolve(undefined)
    ]);
    const isChronopost = Boolean(chronopostLabelRect);
    const cropPlan = isChronopost
        ? buildChronopostCrop(fullCanvas, chronopostLabelRect, barcodeRect)
        : colissimoLabelRect
            ? buildColissimoCrop(fullCanvas, colissimoLabelRect, barcodeRect)
            : buildAutoCrop(fullCanvas, isColissimo, barcodeRect, textAnchorRect);
    const { x: cropX, y: cropY, width: cropWidth, height: cropHeight } = cropPlan.rect;
    // Zoom neutre, on s'appuie sur le crop latÃ©ral.
    const lateralZoom = 1.0;
    const croppedCanvas = document.createElement("canvas");
    const croppedCtx = croppedCanvas.getContext("2d");
    croppedCanvas.width = cropWidth * lateralZoom;
    croppedCanvas.height = cropHeight;
    croppedCtx.drawImage(fullCanvas, cropX, cropY, cropWidth, cropHeight, 0, 0, cropWidth * lateralZoom, cropHeight);
    const rotatedCanvas = document.createElement("canvas");
    const rotatedCtx = rotatedCanvas.getContext("2d");
    if (!cropPlan.rotate) {
        rotatedCanvas.width = cropWidth * lateralZoom;
        rotatedCanvas.height = cropHeight;
        rotatedCtx.drawImage(croppedCanvas, 0, 0);
    }
    else {
        rotatedCanvas.width = cropHeight;
        rotatedCanvas.height = cropWidth * lateralZoom;
        rotatedCtx.translate(0, rotatedCanvas.height);
        rotatedCtx.rotate(-Math.PI / 2);
        rotatedCtx.drawImage(croppedCanvas, 0, 0);
    }
    const img = document.createElement("img");
    img.src = rotatedCanvas.toDataURL("image/png");
    // La cellule impose aussi une hauteur max pour éviter le débordement en preview.
    img.style.width = isChronopost ? "94%" : "100%";
    img.style.maxHeight = "100%";
    img.style.objectFit = "contain";
    img.style.imageRendering = "crisp-edges";
    img.style.height = "auto";
    img.style.display = "block";
    img.style.margin = "0 auto";
    return img;
}
function buildStatus(text, color = "#666") {
    const div = document.createElement("div");
    div.style.fontSize = "11px";
    div.style.color = color;
    div.style.textAlign = "center";
    div.textContent = text;
    return div;
}
async function createCell(label) {
    const cell = document.createElement("div");
    cell.className = "cell";
    if (!label) {
        cell.appendChild(buildStatus("Vide", "#bbb"));
        return cell;
    }
    const placeholder = buildStatus("Chargement du PDF...");
    cell.appendChild(placeholder);
    try {
        const img = await renderLabelToImage(label);
        cell.replaceChild(img, placeholder);
    }
    catch (err) {
        console.error(err);
        placeholder.textContent = "Erreur de rendu du PDF";
        placeholder.style.color = "#b00";
    }
    if (label.note) {
        const note = document.createElement("div");
        note.className = "note";
        note.textContent = label.note;
        cell.appendChild(note);
    }
    return cell;
}
async function loadLabels() {
    const result = await chrome.storage.local.get(STORAGE_KEY);
    return (result[STORAGE_KEY] ?? []);
}
function chunk(arr, size) {
    const res = [];
    for (let i = 0; i < arr.length; i += size) {
        res.push(arr.slice(i, i + size));
    }
    return res;
}
async function buildPage(items) {
    const page = document.createElement("div");
    page.className = "page";
    const hasColissimo = items.some((l) => l?.isColissimo);
    if (hasColissimo)
        page.classList.add("colissimo-mixed");
    const grid = document.createElement("div");
    grid.className = "grid";
    grid.style.gridTemplateColumns = "1fr 1fr";
    grid.style.gridTemplateRows = "repeat(2, 1fr)";
    for (const item of items) {
        const cell = await createCell(item);
        grid.appendChild(cell);
    }
    page.appendChild(grid);
    return page;
}
async function fillGrid() {
    const labels = await loadLabels();
    pages.innerHTML = "";
    for (const group of chunk(labels, 4)) {
        const padded = [...group];
        while (padded.length < 4)
            padded.push(undefined);
        const page = await buildPage(padded);
        pages.appendChild(page);
    }
}
function bindPrint() {
    printButton.addEventListener("click", () => window.print());
}
document.addEventListener("DOMContentLoaded", () => {
    setPrintDocumentTitle();
    void fillGrid();
    bindPrint();
});
