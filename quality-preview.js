/* Live Quality Preview for the ENC converter (homepage, EN + DE).
   Standalone: does NOT touch the main converter script. It re-reads the
   selected file, extracts the embedded JPEG the same way the converter
   does (FF D8 FF scan + header sizes + optional XOR password), and
   re-encodes it at the slider's format/quality so the user sees a live
   preview and an estimated output size BEFORE converting. */
(function () {
  'use strict';

  var lang = (document.documentElement.lang || '').toLowerCase();
  var isDe = lang.indexOf('de') === 0;
  var isId = lang.indexOf('id') === 0;
  var T = isDe ? {
    title: 'Live-Vorschau',
    estSize: 'Geschätzte Dateigröße',
    atQuality: 'bei',
    quality: 'Qualität',
    lossless: 'verlustfrei – die Qualitätseinstellung hat hier keine Auswirkung',
    firstFile: 'Vorschau der ersten Datei',
    hint: 'Bewegen Sie den Regler, um Größe und Qualität live zu vergleichen.',
    updating: 'Wird aktualisiert …',
    unavailable: 'Für diese Datei ist keine Vorschau möglich – bitte versuchen Sie es mit der Umwandlung.',
    original: 'Original'
  } : isId ? {
    title: 'Pratinjau Langsung',
    estSize: 'Perkiraan ukuran',
    atQuality: 'pada',
    quality: 'kualitas',
    lossless: 'tanpa kompresi (pengaturan kualitas tidak berpengaruh)',
    firstFile: 'Pratinjau file pertama',
    hint: 'Geser pengatur untuk membandingkan ukuran dan kualitas secara langsung.',
    updating: 'Memperbarui …',
    unavailable: 'Pratinjau tidak tersedia untuk file ini — silakan coba konversinya.',
    original: 'Asli'
  } : {
    title: 'Live Preview',
    estSize: 'Estimated size',
    atQuality: 'at',
    quality: 'quality',
    lossless: 'lossless – the quality setting has no effect here',
    firstFile: 'Preview of first file',
    hint: 'Move the slider to compare size and quality live.',
    updating: 'Updating …',
    unavailable: 'Preview is not available for this file — please try converting it.',
    original: 'Original'
  };

  var panel, imgEl, sizeEl, dimsEl, hintEl, noteEl;
  var slider, formatSel, fileInput, uploadArea, passwordInput, optionsBox, fileList, convertBtn;
  var currentFile = null;      // File object
  var currentImage = null;     // decoded HTMLImageElement / ImageBitmap source
  var currentW = 0, currentH = 0;
  var encodeToken = 0;
  var debounceTimer = null;

  function $(id) { return document.getElementById(id); }

  function formatBytes(n) {
    if (n < 1024) return n + ' Bytes';
    if (n < 1048576) return (n / 1024).toFixed(1) + ' KB';
    return (n / 1048576).toFixed(2) + ' MB';
  }

  function optionsVisible() {
    return optionsBox && getComputedStyle(optionsBox).display !== 'none';
  }

  /* --- Same JPEG extraction as the main converter (attemptDecryption) --- */
  function xorDecrypt(data, password) {
    var key = new TextEncoder().encode(password);
    var out = new Uint8Array(data.length);
    for (var i = 0; i < data.length; i++) out[i] = data[i] ^ key[i % key.length];
    return out;
  }

  function extractImage(arrayBuffer, password) {
    var data = new Uint8Array(arrayBuffer);
    if (password) data = xorDecrypt(data, password);
    // Scan first 1000 bytes for a JPEG (FF D8 FF) or PNG signature,
    // matching what the main converter can extract.
    var pngSig = [0x89, 0x50, 0x4E, 0x47, 0x0D, 0x0A, 0x1A, 0x0A];
    var limit = Math.min(data.length - 3, 1000);
    for (var i = 0; i < limit; i++) {
      if (data[i] === 0xFF && data[i + 1] === 0xD8 && data[i + 2] === 0xFF) {
        return { bytes: data.slice(i), mime: 'image/jpeg' };
      }
      if (i + 8 <= data.length && pngSig.every(function (b, k) { return data[i + k] === b; })) {
        return { bytes: data.slice(i), mime: 'image/png' };
      }
    }
    return null;
  }

  function decodeImage(found) {
    var blob = new Blob([found.bytes], { type: found.mime });
    if (window.createImageBitmap) {
      return createImageBitmap(blob).catch(function () { return decodeViaElement(blob); });
    }
    return decodeViaElement(blob);
  }

  function decodeViaElement(blob) {
    return new Promise(function (resolve, reject) {
      var url = URL.createObjectURL(blob);
      var im = new Image();
      im.onload = function () { URL.revokeObjectURL(url); resolve(im); };
      im.onerror = function () { URL.revokeObjectURL(url); reject(new Error('decode failed')); };
      im.src = url;
    });
  }

  function showUnavailable() {
    imgEl.style.display = 'none';
    sizeEl.style.display = 'none';
    dimsEl.style.display = 'none';
    hintEl.style.display = 'none';
    noteEl.style.display = 'block';
    noteEl.textContent = T.unavailable;
    panel.style.display = 'block';
  }

  function renderPreview() {
    if (!currentFile || !currentImage || !optionsVisible()) { panel.style.display = 'none'; return; }
    var mime = formatSel ? formatSel.value : 'image/jpeg';
    var q = slider ? parseInt(slider.value, 10) : 95;
    var token = ++encodeToken;
    var fmtName = mime === 'image/png' ? 'PNG' : (mime === 'image/webp' ? 'WebP' : 'JPG');

    // Scaled thumbnail for the visual quality check
    var maxSide = 480;
    var scale = Math.min(1, maxSide / Math.max(currentW, currentH));
    var tw = Math.max(1, Math.round(currentW * scale));
    var th = Math.max(1, Math.round(currentH * scale));
    var thumb = document.createElement('canvas');
    thumb.width = tw; thumb.height = th;
    var tctx = thumb.getContext('2d');
    if (mime !== 'image/png') { tctx.fillStyle = '#ffffff'; tctx.fillRect(0, 0, tw, th); }
    tctx.drawImage(currentImage, 0, 0, tw, th);
    var thumbUrl = thumb.toDataURL(mime === 'image/png' ? 'image/png' : mime, q / 100);
    imgEl.src = thumbUrl;
    imgEl.style.display = 'block';

    // Full-resolution encode for a true size estimate
    sizeEl.textContent = T.updating;
    sizeEl.style.display = 'block';
    dimsEl.textContent = currentW + ' × ' + currentH + ' • ' + T.original + ': ' + formatBytes(currentFile.size);
    dimsEl.style.display = 'block';
    hintEl.textContent = T.hint;
    hintEl.style.display = 'block';
    noteEl.style.display = 'none';
    panel.style.display = 'block';

    var full = document.createElement('canvas');
    full.width = currentW; full.height = currentH;
    var fctx = full.getContext('2d');
    if (mime !== 'image/png') { fctx.fillStyle = '#ffffff'; fctx.fillRect(0, 0, currentW, currentH); }
    fctx.drawImage(currentImage, 0, 0);
    var done = function (blob) {
      if (token !== encodeToken) return; // a newer slider move superseded this
      if (!blob) { showUnavailable(); return; }
      var qText = mime === 'image/png'
        ? fmtName + ' • ' + T.lossless
        : fmtName + ' • ' + T.atQuality + ' ' + q + '% ' + T.quality;
      sizeEl.textContent = T.estSize + ': ~' + formatBytes(blob.size) + ' (' + qText + ')';
    };
    if (full.toBlob) {
      full.toBlob(done, mime, q / 100);
    } else {
      done(null);
    }
  }

  function scheduleRender() {
    clearTimeout(debounceTimer);
    debounceTimer = setTimeout(renderPreview, 250);
  }

  function loadFile(file) {
    if (!file) return;
    currentFile = file;
    currentImage = null;
    var pw = passwordInput ? passwordInput.value : '';
    file.arrayBuffer().then(function (buf) {
      var found = extractImage(buf, pw);
      if (!found) { showUnavailable(); return; }
      return decodeImage(found);
    }).then(function (im) {
      if (!im) return;
      currentImage = im;
      currentW = im.naturalWidth || im.width;
      currentH = im.naturalHeight || im.height;
      renderPreview();
    }).catch(function () { showUnavailable(); });
  }

  function filesFromEvent(e) {
    if (e.dataTransfer && e.dataTransfer.files && e.dataTransfer.files.length) return e.dataTransfer.files;
    if (e.clipboardData && e.clipboardData.files && e.clipboardData.files.length) return e.clipboardData.files;
    if (e.target && e.target.files && e.target.files.length) return e.target.files;
    return null;
  }

  function onFiles(files) {
    if (!files || !files.length) return;
    if (!optionsVisible()) { panel.style.display = 'none'; return; }
    // Preview the first file (converter accepts .enc images)
    loadFile(files[0]);
  }

  function init() {
    panel = $('qualityPreview'); if (!panel) return;
    imgEl = $('qpImg'); sizeEl = $('qpSize'); dimsEl = $('qpDims');
    hintEl = $('qpHint'); noteEl = $('qpNote');
    slider = $('qualitySlider'); formatSel = $('outputFormat');
    fileInput = $('fileInput'); uploadArea = $('uploadArea');
    passwordInput = $('encryptionKey'); optionsBox = $('converterOptions');
    fileList = $('fileList'); convertBtn = $('convertBtn');

    $('qpTitle').textContent = T.title;

    if (fileInput) fileInput.addEventListener('change', function (e) { onFiles(filesFromEvent(e)); });
    if (uploadArea) uploadArea.addEventListener('drop', function (e) { onFiles(filesFromEvent(e)); });
    document.addEventListener('paste', function (e) { onFiles(filesFromEvent(e)); });
    if (slider) slider.addEventListener('input', scheduleRender);
    if (formatSel) formatSel.addEventListener('change', renderPreview);
    if (passwordInput) passwordInput.addEventListener('change', function () { if (currentFile) loadFile(currentFile); });
    if (convertBtn) convertBtn.addEventListener('click', function () { panel.style.display = 'none'; });

    // If the user removes all files, hide the preview
    if (fileList && window.MutationObserver) {
      new MutationObserver(function () {
        if (!fileList.children.length && !fileList.textContent.trim()) {
          currentFile = null; currentImage = null; panel.style.display = 'none';
        }
      }).observe(fileList, { childList: true, subtree: true });
    }
  }

  if (document.readyState === 'loading') {
    document.addEventListener('DOMContentLoaded', init);
  } else {
    init();
  }
})();
