/* ENC to JPG Converter — shared EN converter logic.
   What this tool actually does:
   - ENC/image -> JPG/PNG/WebP: looks for a JPEG or PNG signature inside the
     first 1000 bytes (renamed images and simple header wrappers), optionally
     XOR-decodes with a password first, then re-encodes through a canvas.
     It cannot decrypt WhatsApp end-to-end encrypted backups, S-63 charts,
     CopySafe/DRM files, or any strongly encrypted file.
   - JPG -> ENC: XOR-obfuscates the file with a password. This is a simple
     encoding, NOT secure encryption; use the Universal Converter page
     (AES-GCM) if you need real password encryption.
   - Compress: re-encodes as JPG at a chosen quality, or searches quality
     (and, if allowed, dimensions) to fit under a target size in KB.
   - HEIC/HEIF files are decoded with the heic2any library when the page
     loads it. Everything runs locally in the browser. */
(function () {
  'use strict';

  function xorBytes(data, password) {
    var key = new TextEncoder().encode(password);
    var out = new Uint8Array(data.length);
    for (var i = 0; i < data.length; i++) out[i] = data[i] ^ key[i % key.length];
    return out;
  }

  /* Find an embedded JPEG (FF D8 FF) or PNG (89 50 4E 47) near the start. */
  function extractImageBytes(arrayBuffer, password) {
    var data = new Uint8Array(arrayBuffer);
    if (password) data = xorBytes(data, password);
    var limit = Math.min(data.length - 4, 1000);
    for (var i = 0; i < limit; i++) {
      if (data[i] === 0xFF && data[i + 1] === 0xD8 && data[i + 2] === 0xFF) {
        return { bytes: data.slice(i), type: 'image/jpeg' };
      }
      if (data[i] === 0x89 && data[i + 1] === 0x50 && data[i + 2] === 0x4E && data[i + 3] === 0x47) {
        return { bytes: data.slice(i), type: 'image/png' };
      }
    }
    var headers = [0, 16, 32, 64, 128, 256, 512];
    for (var h = 0; h < headers.length; h++) {
      var off = headers[h];
      if (data.length > off + 1 && data[off] === 0xFF && data[off + 1] === 0xD8) {
        return { bytes: data.slice(off), type: 'image/jpeg' };
      }
    }
    return null;
  }

  function loadImageFromBlob(blob) {
    return new Promise(function (resolve, reject) {
      var url = URL.createObjectURL(blob);
      var img = new Image();
      img.onload = function () { URL.revokeObjectURL(url); resolve(img); };
      img.onerror = function () { URL.revokeObjectURL(url); reject(new Error('decode')); };
      img.src = url;
    });
  }

  function canvasToBlob(canvas, type, quality) {
    return new Promise(function (resolve) {
      canvas.toBlob(resolve, type, quality);
    });
  }

  /* Draw an image onto a canvas (white background for JPEG so transparency
     flattens predictably) and encode it. */
  function encodeImage(img, width, height, type, quality) {
    var canvas = document.createElement('canvas');
    canvas.width = Math.max(1, Math.round(width));
    canvas.height = Math.max(1, Math.round(height));
    var ctx = canvas.getContext('2d');
    if (type === 'image/jpeg') {
      ctx.fillStyle = '#ffffff';
      ctx.fillRect(0, 0, canvas.width, canvas.height);
    }
    ctx.drawImage(img, 0, 0, canvas.width, canvas.height);
    return canvasToBlob(canvas, type, type === 'image/png' ? undefined : quality);
  }

  async function convertEncOrImage(file, password, outputType, quality) {
    var name = file.name.toLowerCase();
    if (/\.(heic|heif)$/.test(name)) {
      if (typeof heic2any === 'undefined') {
        throw new Error('The HEIC decoder library did not load. Check your connection and reload the page.');
      }
      var converted = await heic2any({
        blob: file,
        toType: outputType,
        quality: outputType === 'image/png' ? undefined : quality
      });
      return Array.isArray(converted) ? converted[0] : converted;
    }
    var buffer = await file.arrayBuffer();
    var found = extractImageBytes(buffer, password);
    var blob;
    if (found) {
      blob = new Blob([found.bytes], { type: found.type });
    } else if (!password && file.type && file.type.indexOf('image/') === 0) {
      /* A plain image file (WebP, AVIF, JFIF, PNG, JPG): let the browser
         decode it directly and re-encode to the chosen format. */
      blob = file;
    } else {
      throw new Error('No readable image found in "' + file.name + '". It may be strongly encrypted (for example a WhatsApp backup), ' +
        'protected by DRM, or not an image at all. This tool only works with renamed images and some simply-encoded .enc files.');
    }
    var img;
    try {
      img = await loadImageFromBlob(blob);
    } catch (e) {
      throw new Error('"' + file.name + '" could not be decoded as an image by this browser. ' +
        'It may use strong encryption that this tool cannot open.');
    }
    var out = await encodeImage(img, img.naturalWidth, img.naturalHeight, outputType, quality);
    if (!out) throw new Error('Encoding failed for "' + file.name + '".');
    return out;
  }

  async function compressToQuality(file, quality) {
    var img = await loadImageFromBlob(file);
    return encodeImage(img, img.naturalWidth, img.naturalHeight, 'image/jpeg', quality);
  }

  /* Fit an image under targetBytes: first search JPEG quality at full size;
     if that is not enough and resizing is allowed, shrink dimensions and
     search again. Returns the smallest result found that fits, or the
     smallest result overall if the target cannot be reached. */
  async function compressToTarget(file, targetBytes, allowResize) {
    var img = await loadImageFromBlob(file);
    var scale = 1;
    var best = null;
    for (var attempt = 0; attempt < 8; attempt++) {
      var w = img.naturalWidth * scale;
      var h = img.naturalHeight * scale;
      var lo = 0.05, hi = 0.95, fit = null, smallest = null;
      for (var i = 0; i < 8; i++) {
        var q = (lo + hi) / 2;
        var blob = await encodeImage(img, w, h, 'image/jpeg', q);
        if (!blob) break;
        if (!smallest || blob.size < smallest.size) smallest = blob;
        if (blob.size <= targetBytes) { fit = blob; lo = q; } else { hi = q; }
      }
      if (fit) return fit;
      if (smallest && (!best || smallest.size < best.size)) best = smallest;
      if (!allowResize) break;
      /* Estimate the shrink factor from how far over target we are. */
      var ratio = smallest ? Math.sqrt(targetBytes / smallest.size) : 0.8;
      scale *= Math.min(0.9, Math.max(0.5, ratio));
      if (w * scale < 50 || h * scale < 50) break;
    }
    return best;
  }

  function formatBytes(bytes) {
    if (bytes === 0) return '0 Bytes';
    var i = Math.floor(Math.log(bytes) / Math.log(1024));
    return Math.round(bytes / Math.pow(1024, i) * 100) / 100 + ' ' + ['Bytes', 'KB', 'MB', 'GB'][i];
  }

  document.addEventListener('DOMContentLoaded', function () {
    var $ = function (id) { return document.getElementById(id); };
    var uploadArea = $('uploadArea'), fileInput = $('fileInput'), fileList = $('fileList');
    if (!uploadArea || !fileInput) return;
    var passwordSection = $('passwordSection'), passwordInput = $('encryptionKey');
    var passwordLabel = $('passwordLabel');
    var convertBtn = $('convertBtn'), convertBtnText = $('convertBtnText');
    var progressSection = $('progressSection'), progressFill = $('progressFill'), progressText = $('progressText');
    var resultsSection = $('resultsSection'), resultsGrid = $('resultsGrid'), resultsTitle = $('resultsTitle');
    var downloadAllBtn = $('downloadAllBtn');
    var uploadTitle = $('uploadTitle'), uploadInfo = $('uploadInfo');
    var qualitySlider = $('qualitySlider'), qualityValue = $('qualityValue');
    var outputFormat = $('outputFormat'), qualitySelect = $('qualitySelect');
    var converterOptions = $('converterOptions');

    var files = [];
    var results = [];
    var forcedFormat = null; /* set by PNG/JPG mode buttons on pages without a format select */
    if (!outputFormat && ($('encToPngBtn') || $('webpToPngBtn')) && !$('encToJpgBtn') && !$('webpToJpgBtn')) forcedFormat = 'image/png';

    var hasEncBtn = !!$('encToJpgBtn') || !!$('encToPngBtn') || !!$('webpToJpgBtn');
    var mode = (!hasEncBtn && $('compressBtn')) ? 'compress-image' : 'enc-to-jpg';

    function currentOutputType() {
      if (outputFormat) return outputFormat.value;
      return forcedFormat || 'image/jpeg';
    }
    function currentQuality() {
      if (qualitySlider) return parseInt(qualitySlider.value, 10) / 100;
      if (qualitySelect) return parseFloat(qualitySelect.value) || 0.95;
      return 0.95;
    }
    function outputName() {
      var t = currentOutputType();
      return t === 'image/png' ? 'PNG' : t === 'image/webp' ? 'WebP' : 'JPG';
    }
    function updateConvertLabel() {
      if (!convertBtnText) return;
      if (mode === 'compress-image') convertBtnText.textContent = 'Compress Images';
      else if (mode === 'jpg-to-enc') convertBtnText.textContent = 'Convert to ENC';
      else convertBtnText.textContent = 'Convert to ' + outputName();
    }

    function toast(message, type) {
      var el = document.createElement('div');
      el.style.cssText = 'position:fixed;top:20px;right:20px;background:' +
        (type === 'error' ? '#EF4444' : type === 'success' ? '#10B981' : '#6366F1') +
        ';color:white;padding:1rem 1.5rem;border-radius:0.5rem;box-shadow:0 4px 16px rgba(0,0,0,0.3);' +
        'z-index:10000;max-width:340px;';
      el.textContent = message;
      document.body.appendChild(el);
      setTimeout(function () { if (el.parentNode) el.parentNode.removeChild(el); }, 4500);
    }

    function setMode(next, format) {
      mode = next;
      if (format) forcedFormat = format;
      [['encToJpgBtn', 'enc-to-jpg', 'image/jpeg'], ['encToPngBtn', 'enc-to-jpg', 'image/png'],
       ['webpToJpgBtn', 'enc-to-jpg', 'image/jpeg'], ['webpToPngBtn', 'enc-to-jpg', 'image/png'],
       ['jpgToEncBtn', 'jpg-to-enc', null], ['pngToEncBtn', 'jpg-to-enc', null],
       ['compressBtn', 'compress-image', null]].forEach(function (cfg) {
        var btn = $(cfg[0]);
        if (btn) btn.classList.toggle('active', mode === cfg[1] && (!cfg[2] || currentOutputType() === cfg[2]));
      });
      files = [];
      results = [];
      if (fileList) fileList.innerHTML = '';
      if (convertBtn) convertBtn.style.display = 'none';
      if (progressSection) progressSection.style.display = 'none';
      if (resultsSection) resultsSection.style.display = 'none';
      if (converterOptions) converterOptions.style.display = mode === 'enc-to-jpg' ? 'flex' : 'none';

      var accept = (fileInput.getAttribute('data-accept') || fileInput.getAttribute('accept') || '');
      if (mode === 'compress-image') {
        fileInput.setAttribute('accept', 'image/*');
        if (passwordSection) passwordSection.style.display = 'none';
      } else if (mode === 'jpg-to-enc') {
        fileInput.setAttribute('accept', '.jpg,.jpeg,.jpe,.jfif,.png,image/jpeg,image/png');
        if (passwordSection) passwordSection.style.display = 'block';
        if (passwordLabel) passwordLabel.textContent = 'Password for simple XOR encoding (required):';
      } else {
        if (accept) fileInput.setAttribute('accept', accept);
        /* Only show the password box on pages that are really about .enc
           files; on HEIC/WebP/JFIF pages it would just confuse people. */
        var encFocused = /(^|,)\s*\.enc\s*(,|$)/.test(accept) && !/heic|webp|avif|jfif/.test(accept);
        if (passwordSection) passwordSection.style.display = encFocused ? 'block' : 'none';
        if (passwordLabel) passwordLabel.textContent = 'Password (only if this .enc file was XOR-encoded with one):';
      }
      updateConvertLabel();
    }

    [['encToJpgBtn', 'enc-to-jpg', 'image/jpeg'], ['encToPngBtn', 'enc-to-jpg', 'image/png'],
     ['webpToJpgBtn', 'enc-to-jpg', 'image/jpeg'], ['webpToPngBtn', 'enc-to-jpg', 'image/png'],
     ['jpgToEncBtn', 'jpg-to-enc', null], ['pngToEncBtn', 'jpg-to-enc', null],
     ['compressBtn', 'compress-image', null]].forEach(function (cfg) {
      var btn = $(cfg[0]);
      if (btn) btn.addEventListener('click', function () { setMode(cfg[1], cfg[2]); });
    });

    if (qualitySlider && qualityValue) {
      qualitySlider.addEventListener('input', function () { qualityValue.textContent = qualitySlider.value + '%'; });
    }
    if (outputFormat) outputFormat.addEventListener('change', updateConvertLabel);
    if (downloadAllBtn && typeof JSZip === 'undefined') {
      downloadAllBtn.textContent = 'Download All Files';
    }

    function accepts(file) {
      var ext = file.name.split('.').pop().toLowerCase();
      if (mode === 'compress-image') return file.type.indexOf('image/') === 0;
      if (mode === 'jpg-to-enc') return file.type.indexOf('image/') === 0 || /^(jpg|jpeg|jpe|jfif|png)$/.test(ext);
      return ext === 'enc' || file.type.indexOf('image/') === 0 || file.type === '' ||
        /^(heic|heif|webp|avif|jfif|jpg|jpeg|png)$/.test(ext);
    }

    function addFiles(list) {
      Array.from(list).forEach(function (file) {
        if (accepts(file)) files.push(file);
        else toast('"' + file.name + '" is not a supported file for this tool.', 'error');
      });
      renderFileList();
      if (files.length && convertBtn) convertBtn.style.display = 'inline-flex';
    }

    function renderFileList() {
      if (!fileList) return;
      fileList.innerHTML = '';
      files.forEach(function (file, index) {
        var item = document.createElement('div');
        item.className = 'file-item';
        var info = document.createElement('div');
        info.className = 'file-info';
        var icon = document.createElement('div');
        icon.className = 'file-icon';
        icon.textContent = (file.name.split('.').pop() || 'FILE').toUpperCase().slice(0, 4);
        var details = document.createElement('div');
        details.className = 'file-details';
        var title = document.createElement('h4');
        title.textContent = file.name;
        var size = document.createElement('p');
        size.textContent = formatBytes(file.size);
        details.appendChild(title);
        details.appendChild(size);
        info.appendChild(icon);
        info.appendChild(details);
        var remove = document.createElement('button');
        remove.className = 'file-remove';
        remove.setAttribute('aria-label', 'Remove ' + file.name);
        remove.innerHTML = '<svg width="20" height="20" viewBox="0 0 20 20" fill="none" xmlns="http://www.w3.org/2000/svg">' +
          '<path d="M15 5L5 15M5 5L15 15" stroke="currentColor" stroke-width="2" stroke-linecap="round"/></svg>';
        remove.addEventListener('click', function () {
          files.splice(index, 1);
          renderFileList();
          if (!files.length && convertBtn) convertBtn.style.display = 'none';
        });
        item.appendChild(info);
        item.appendChild(remove);
        fileList.appendChild(item);
      });
    }

    uploadArea.addEventListener('click', function () { fileInput.click(); });
    fileInput.addEventListener('change', function (e) { addFiles(e.target.files); });
    uploadArea.addEventListener('dragover', function (e) { e.preventDefault(); uploadArea.classList.add('drag-over'); });
    uploadArea.addEventListener('dragleave', function () { uploadArea.classList.remove('drag-over'); });
    uploadArea.addEventListener('drop', function (e) {
      e.preventDefault();
      uploadArea.classList.remove('drag-over');
      addFiles(e.dataTransfer.files);
    });
    document.addEventListener('paste', function (e) {
      var pasted = e.clipboardData && e.clipboardData.files;
      if (pasted && pasted.length) {
        e.preventDefault();
        addFiles(pasted);
        toast(pasted.length + ' file(s) pasted', 'success');
      }
    });

    function downloadResult(index) {
      var result = results[index];
      var url = URL.createObjectURL(result.data);
      var a = document.createElement('a');
      a.href = url;
      a.download = result.name;
      document.body.appendChild(a);
      a.click();
      document.body.removeChild(a);
      setTimeout(function () { URL.revokeObjectURL(url); }, 1000);
    }
    window.downloadSingle = downloadResult;

    function showResults() {
      if (!resultsSection || !resultsGrid) return;
      resultsSection.style.display = 'block';
      resultsGrid.innerHTML = '';
      if (resultsTitle) {
        resultsTitle.textContent = mode === 'compress-image' ? 'Compressed Images'
          : mode === 'jpg-to-enc' ? 'Encoded ENC Files' : 'Converted ' + outputName() + ' Files';
      }
      results.forEach(function (result, index) {
        var item = document.createElement('div');
        item.className = 'result-item';
        if (result.isImage) {
          var url = URL.createObjectURL(result.data);
          var link = document.createElement('a');
          link.href = url;
          link.target = '_blank';
          link.rel = 'noopener';
          link.title = 'Click to view full size';
          var img = document.createElement('img');
          img.src = url;
          img.alt = result.name;
          img.className = 'result-preview';
          link.appendChild(img);
          item.appendChild(link);
          var meta = document.createElement('p');
          meta.className = 'result-meta';
          meta.textContent = (result.width ? result.width + ' × ' + result.height + ' • ' : '') +
            formatBytes(result.data.size) +
            (result.originalSize ? ' (was ' + formatBytes(result.originalSize) + ')' : '');
          item.appendChild(meta);
        } else {
          var box = document.createElement('div');
          box.className = 'result-preview';
          box.style.cssText = 'display:flex;align-items:center;justify-content:center;background:var(--card-bg);border:1px solid var(--card-border);';
          box.innerHTML = '<div style="text-align:center;"><div style="font-size:3rem;">🔒</div>' +
            '<p style="font-size:0.75rem;margin-top:0.5rem;color:var(--text-secondary);">ENC File</p></div>';
          item.appendChild(box);
        }
        var btn = document.createElement('button');
        btn.className = 'result-download';
        btn.textContent = 'Download ' + result.name;
        btn.addEventListener('click', function () { downloadResult(index); });
        item.appendChild(btn);
        resultsGrid.appendChild(item);
      });
      resultsSection.scrollIntoView({ behavior: 'smooth', block: 'nearest' });
    }

    if (convertBtn) {
      convertBtn.addEventListener('click', async function () {
        var password = passwordInput ? passwordInput.value : '';
        if (mode === 'jpg-to-enc' && !password) {
          toast('Please enter a password for the XOR encoding.', 'error');
          return;
        }
        convertBtn.disabled = true;
        if (progressSection) progressSection.style.display = 'block';
        if (resultsSection) resultsSection.style.display = 'none';
        results = [];
        var failures = 0;

        for (var i = 0; i < files.length; i++) {
          var file = files[i];
          if (progressFill) progressFill.style.width = ((i + 1) / files.length * 100) + '%';
          if (progressText) progressText.textContent = 'Processing ' + (i + 1) + ' of ' + files.length + '...';
          try {
            var data, outName;
            if (mode === 'compress-image') {
              var targetInput = $('targetKb');
              var targetKb = targetInput ? parseFloat(targetInput.value) : NaN;
              if (targetKb && targetKb >= 1) {
                var resizeBox = $('allowResize');
                data = await compressToTarget(file, targetKb * 1024, !resizeBox || resizeBox.checked);
              } else {
                var slider = $('compressionSlider');
                data = await compressToQuality(file, slider ? parseInt(slider.value, 10) / 100 : 0.6);
              }
              if (!data) throw new Error('Compression failed for "' + file.name + '".');
              outName = file.name.replace(/\.[^/.]+$/, '') + '-compressed.jpg';
            } else if (mode === 'enc-to-jpg') {
              var type = currentOutputType();
              data = await convertEncOrImage(file, password, type, currentQuality());
              var ext = type === 'image/png' ? '.png' : type === 'image/webp' ? '.webp' : '.jpg';
              outName = file.name.replace(/\.(enc|jfif|webp|avif|heic|heif|png|jpeg|jpg)$/i, '') + ext;
              if (outName === ext) outName = 'converted' + ext;
            } else {
              var buffer = await file.arrayBuffer();
              data = new Blob([xorBytes(new Uint8Array(buffer), password)], { type: 'application/octet-stream' });
              outName = file.name.replace(/\.(jpg|jpeg|jpe|jfif|png)$/i, '') + '.enc';
            }
            var width = 0, height = 0;
            if (mode !== 'jpg-to-enc') {
              try {
                var probe = await loadImageFromBlob(data);
                width = probe.naturalWidth;
                height = probe.naturalHeight;
              } catch (e) { /* preview dimensions are optional */ }
            }
            results.push({
              name: outName, data: data, width: width, height: height,
              originalSize: file.size, isImage: mode !== 'jpg-to-enc'
            });
          } catch (err) {
            failures++;
            toast(err.message || ('Failed to convert ' + file.name), 'error');
          }
        }

        if (progressFill) progressFill.style.width = '100%';
        if (progressText) {
          progressText.textContent = failures
            ? 'Done — ' + results.length + ' converted, ' + failures + ' could not be converted.'
            : 'Conversion complete!';
        }
        setTimeout(function () {
          if (results.length) showResults();
          convertBtn.disabled = false;
        }, 400);
      });
    }

    if (downloadAllBtn) {
      downloadAllBtn.addEventListener('click', async function () {
        if (!results.length) return;
        if (typeof JSZip !== 'undefined') {
          try {
            var zip = new JSZip();
            results.forEach(function (r) { zip.file(r.name, r.data); });
            var blob = await zip.generateAsync({ type: 'blob' });
            var url = URL.createObjectURL(blob);
            var a = document.createElement('a');
            a.href = url;
            a.download = 'converted-files.zip';
            document.body.appendChild(a);
            a.click();
            document.body.removeChild(a);
            setTimeout(function () { URL.revokeObjectURL(url); }, 1000);
            toast('ZIP downloaded!', 'success');
            return;
          } catch (e) { /* fall through to individual downloads */ }
        }
        for (var i = 0; i < results.length; i++) {
          downloadResult(i);
          await new Promise(function (r) { setTimeout(r, 250); });
        }
        toast('All files downloaded!', 'success');
      });
    }

    /* Remember the page's own accept list, then apply the starting mode so
       the password box / options visibility is correct on load. */
    fileInput.setAttribute('data-accept', fileInput.getAttribute('accept') || '');
    setMode(mode, null);
  });
})();
