/* ENC File Viewer: identify what is inside a .enc file.
   Recognises a JPEG/PNG/PDF behind a small header wrapper, readable text,
   and XOR-encoded files (with the password). Everything else is reported
   as binary data. Cannot decrypt WhatsApp end-to-end encrypted backups,
   S-63 charts, DRM media or strongly encrypted files. Runs locally. */
document.addEventListener('DOMContentLoaded', function () {
  var dropzone = document.getElementById('dropzone');
  var fileInput = document.getElementById('fileInput');
  var fileInfo = document.getElementById('fileInfo');
  var fileName = document.getElementById('fileName');
  var removeBtn = document.getElementById('removeFileBtn');
  var viewBtn = document.getElementById('decryptBtn');
  var passwordInput = document.getElementById('decryptionKey');
  var errorBox = document.getElementById('errorMessage');
  var resultsArea = document.getElementById('resultsArea');
  var previewTab = document.getElementById('previewTab');
  var textPreview = document.getElementById('decryptedTextPreview');
  var downloadBtn = document.getElementById('downloadBtn');
  var selected = null;
  var decodedBlob = null;
  var decodedName = '';

  function showError(msg) { errorBox.textContent = msg; errorBox.style.display = 'block'; }
  function hideError() { errorBox.style.display = 'none'; }

  document.querySelectorAll('.tab-btn').forEach(function (btn) {
    btn.addEventListener('click', function () {
      document.querySelectorAll('.tab-btn').forEach(function (b) { b.classList.remove('active'); });
      btn.classList.add('active');
      document.querySelectorAll('.tab-content').forEach(function (c) { c.classList.remove('active'); });
      document.getElementById(btn.dataset.tab + 'Tab').classList.add('active');
    });
  });

  function pick(file) {
    hideError();
    if (!file) return;
    if (!/\.enc$/i.test(file.name)) {
      showError('Please select a .enc file.');
      return;
    }
    selected = file;
    fileName.textContent = file.name;
    fileInfo.style.display = 'flex';
    viewBtn.disabled = false;
    resultsArea.style.display = 'none';
  }
  dropzone.addEventListener('click', function (e) {
    if (e.target.id !== 'browseBtn') fileInput.click();
  });
  dropzone.addEventListener('dragover', function (e) { e.preventDefault(); dropzone.style.borderColor = '#6366F1'; });
  dropzone.addEventListener('dragleave', function () { dropzone.style.borderColor = ''; });
  dropzone.addEventListener('drop', function (e) {
    e.preventDefault();
    dropzone.style.borderColor = '';
    if (e.dataTransfer.files.length) pick(e.dataTransfer.files[0]);
  });
  fileInput.addEventListener('change', function (e) {
    if (e.target.files.length) pick(e.target.files[0]);
  });
  removeBtn.addEventListener('click', function () {
    selected = null;
    decodedBlob = null;
    fileInput.value = '';
    fileInfo.style.display = 'none';
    viewBtn.disabled = true;
    resultsArea.style.display = 'none';
    hideError();
  });

  function xorBytes(data, password) {
    var key = new TextEncoder().encode(password);
    var out = new Uint8Array(data.length);
    for (var i = 0; i < data.length; i++) out[i] = data[i] ^ key[i % key.length];
    return out;
  }

  function identify(buffer, password) {
    var data = new Uint8Array(buffer);
    if (password) data = xorBytes(data, password);
    var limit = Math.min(data.length - 4, 1000);
    for (var i = 0; i < limit; i++) {
      if (data[i] === 0xFF && data[i + 1] === 0xD8 && data[i + 2] === 0xFF) {
        return { kind: 'image', label: 'JPEG image', ext: '.jpg', blob: new Blob([data.slice(i)], { type: 'image/jpeg' }) };
      }
      if (data[i] === 0x89 && data[i + 1] === 0x50 && data[i + 2] === 0x4E && data[i + 3] === 0x47) {
        return { kind: 'image', label: 'PNG image', ext: '.png', blob: new Blob([data.slice(i)], { type: 'image/png' }) };
      }
      if (data[i] === 0x25 && data[i + 1] === 0x50 && data[i + 2] === 0x44 && data[i + 3] === 0x46) {
        return { kind: 'pdf', label: 'PDF document', ext: '.pdf', blob: new Blob([data.slice(i)], { type: 'application/pdf' }) };
      }
    }
    var text = new TextDecoder('utf-8', { fatal: false }).decode(data);
    var printable = 0;
    for (var j = 0; j < text.length; j++) {
      var c = text.charCodeAt(j);
      if ((c >= 32 && c < 127) || c === 10 || c === 13 || c === 9 || c > 159) printable++;
    }
    if (text.length > 0 && printable / text.length > 0.95) {
      return { kind: 'text', label: 'readable text', ext: '.txt', text: text, blob: new Blob([data], { type: 'text/plain' }) };
    }
    return { kind: 'binary', label: 'binary data', ext: '.bin', blob: new Blob([data], { type: 'application/octet-stream' }) };
  }

  viewBtn.addEventListener('click', async function () {
    if (!selected) return;
    hideError();
    viewBtn.disabled = true;
    try {
      var found = identify(await selected.arrayBuffer(), passwordInput.value);
      decodedBlob = found.blob;
      decodedName = selected.name.replace(/\.enc$/i, '') + found.ext;

      previewTab.querySelectorAll('img, iframe, .viewer-note').forEach(function (el) { el.remove(); });
      var note = document.createElement('p');
      note.className = 'viewer-note';
      note.style.cssText = 'padding:12px;text-align:left;color:var(--text-primary);';
      if (found.kind === 'binary') {
        note.textContent = 'This file contains binary data that is not a readable image, text or PDF. ' +
          'It is probably a chat backup, a chart, DRM media or a strongly encrypted file, which only the ' +
          'original software can open. This viewer cannot decrypt WhatsApp end-to-end encrypted backups.';
        textPreview.style.display = 'none';
      } else {
        note.textContent = 'Found: ' + found.label + '. You can preview it below and download the decoded file from the Download tab.';
        if (found.kind === 'text') {
          textPreview.value = found.text;
          textPreview.style.display = 'block';
        } else {
          textPreview.style.display = 'none';
          var url = URL.createObjectURL(found.blob);
          if (found.kind === 'image') {
            var img = document.createElement('img');
            img.src = url;
            img.alt = 'Decoded image preview';
            img.style.cssText = 'max-width:100%;border-radius:8px;margin-top:10px;';
            previewTab.appendChild(img);
          } else {
            var frame = document.createElement('iframe');
            frame.src = url;
            frame.title = 'Decoded PDF preview';
            frame.style.cssText = 'width:100%;height:500px;border:1px solid #ccc;margin-top:10px;';
            previewTab.appendChild(frame);
          }
        }
      }
      previewTab.insertBefore(note, previewTab.firstChild);
      resultsArea.style.display = 'block';
      resultsArea.scrollIntoView({ behavior: 'smooth' });
    } catch (err) {
      showError('Could not read this file: ' + err.message);
    } finally {
      viewBtn.disabled = false;
    }
  });

  downloadBtn.addEventListener('click', function () {
    if (!decodedBlob) return;
    var url = URL.createObjectURL(decodedBlob);
    var a = document.createElement('a');
    a.href = url;
    a.download = decodedName || 'decoded-file';
    document.body.appendChild(a);
    a.click();
    document.body.removeChild(a);
    setTimeout(function () { URL.revokeObjectURL(url); }, 1000);
  });
});
