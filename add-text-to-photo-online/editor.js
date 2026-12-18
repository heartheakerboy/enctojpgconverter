/* Add text / name & date to a photo. Canvas-based, runs locally.
   Supports: name line, date line, extra text line, font, size, colour,
   position, shadow, background bar, and centre-crop presets
   (passport 3.5x4.5, US passport 2x2, square, 4x6). The crop is always
   centred — there is no drag-to-move crop area. Output is a JPG. */
document.addEventListener('DOMContentLoaded', function () {
  var dropzone = document.getElementById('dropzone');
  var fileInput = document.getElementById('fileInput');
  var workspace = document.getElementById('editorWorkspace');
  var errorBox = document.getElementById('errorMessage');
  var canvas = document.getElementById('photoCanvas');
  var ctx = canvas.getContext('2d');
  var nameInput = document.getElementById('nameInput');
  var dateInput = document.getElementById('dateInput');
  var customText = document.getElementById('customText');
  var fontSize = document.getElementById('fontSizeSlider');
  var textColor = document.getElementById('textColor');
  var fontFamily = document.getElementById('fontFamily');
  var textPosition = document.getElementById('textPosition');
  var addShadow = document.getElementById('addShadow');
  var addBgBar = document.getElementById('addBgBar');
  var downloadBtn = document.getElementById('downloadBtn');
  var resetBtn = document.getElementById('resetBtn');
  var img = new Image();
  var loaded = false;
  var cropRatio = null;
  var ratios = { none: null, passport: 3.5 / 4.5, uspassport: 1, square: 1, photo46: 4 / 6 };

  function showError(msg) { errorBox.textContent = msg; errorBox.style.display = 'block'; }

  function loadFile(file) {
    if (!file || file.type.indexOf('image/') !== 0) {
      showError('Please select a valid image file (PNG, JPG, WEBP).');
      return;
    }
    errorBox.style.display = 'none';
    var reader = new FileReader();
    reader.onload = function (e) {
      img.onload = function () {
        loaded = true;
        dropzone.style.display = 'none';
        workspace.style.display = 'block';
        draw();
      };
      img.src = e.target.result;
    };
    reader.readAsDataURL(file);
  }

  function draw() {
    if (!loaded) return;
    var sx = 0, sy = 0, sw = img.width, sh = img.height;
    if (cropRatio) {
      if (img.width / img.height > cropRatio) {
        sw = Math.round(img.height * cropRatio);
        sx = Math.round((img.width - sw) / 2);
      } else {
        sh = Math.round(img.width / cropRatio);
        sy = Math.round((img.height - sh) / 2);
      }
    }
    canvas.width = sw;
    canvas.height = sh;
    ctx.drawImage(img, sx, sy, sw, sh, 0, 0, sw, sh);

    var lines = [];
    if (nameInput.value.trim()) lines.push(nameInput.value.trim());
    if (dateInput.value) {
      lines.push(new Date(dateInput.value + 'T00:00:00').toLocaleDateString('en-GB', {
        day: '2-digit', month: '2-digit', year: 'numeric'
      }));
    }
    if (customText.value.trim()) lines.push(customText.value.trim());
    if (!lines.length) return;

    var size = parseInt(fontSize.value, 10) * Math.max(0.5, sw / 1000);
    ctx.font = 'bold ' + size + 'px "' + fontFamily.value + '", sans-serif';
    var pos = textPosition.value;
    var align = pos.indexOf('left') >= 0 ? 'left' : pos.indexOf('right') >= 0 ? 'right' : 'center';
    ctx.textAlign = align;
    var pad = size;
    var x = align === 'left' ? pad : align === 'right' ? sw - pad : sw / 2;
    var lineHeight = 1.4 * size;
    var blockHeight = lines.length * lineHeight;
    var top = pos.indexOf('top') === 0 ? pad
      : pos === 'center' ? (sh - blockHeight) / 2
      : sh - blockHeight - pad;

    if (addBgBar && addBgBar.checked) {
      var maxW = 0;
      lines.forEach(function (line) { maxW = Math.max(maxW, ctx.measureText(line).width); });
      var barPad = 0.5 * size;
      var barX = align === 'left' ? x - barPad : align === 'right' ? x - maxW - barPad : x - maxW / 2 - barPad;
      ctx.save();
      ctx.fillStyle = 'rgba(255,255,255,0.92)';
      ctx.beginPath();
      var bx = barX, by = top - barPad / 2, bw = maxW + barPad * 2, bh = blockHeight + barPad, r = 8;
      ctx.moveTo(bx + r, by);
      ctx.arcTo(bx + bw, by, bx + bw, by + bh, r);
      ctx.arcTo(bx + bw, by + bh, bx, by + bh, r);
      ctx.arcTo(bx, by + bh, bx, by, r);
      ctx.arcTo(bx, by, bx + bw, by, r);
      ctx.closePath();
      ctx.fill();
      ctx.restore();
    }

    ctx.fillStyle = textColor.value;
    lines.forEach(function (line, i) {
      if (addShadow.checked && !(addBgBar && addBgBar.checked)) {
        ctx.shadowColor = 'rgba(0,0,0,0.8)';
        ctx.shadowBlur = Math.max(4, 0.1 * size);
        ctx.shadowOffsetX = Math.max(2, 0.05 * size);
        ctx.shadowOffsetY = Math.max(2, 0.05 * size);
      }
      ctx.fillText(line, x, top + size + i * lineHeight);
    });
    ctx.shadowColor = 'transparent';
    ctx.shadowBlur = 0;
    ctx.shadowOffsetX = 0;
    ctx.shadowOffsetY = 0;
  }

  dropzone.addEventListener('click', function () { fileInput.click(); });
  dropzone.addEventListener('dragover', function (e) { e.preventDefault(); dropzone.style.borderColor = '#6366F1'; });
  dropzone.addEventListener('dragleave', function () { dropzone.style.borderColor = ''; });
  dropzone.addEventListener('drop', function (e) {
    e.preventDefault();
    dropzone.style.borderColor = '';
    if (e.dataTransfer.files.length) loadFile(e.dataTransfer.files[0]);
  });
  fileInput.addEventListener('change', function (e) {
    if (e.target.files.length) loadFile(e.target.files[0]);
  });
  [nameInput, dateInput, customText, fontSize, textColor, fontFamily, textPosition].forEach(function (el) {
    el.addEventListener('input', draw);
  });
  addShadow.addEventListener('change', draw);
  if (addBgBar) addBgBar.addEventListener('change', draw);

  document.querySelectorAll('.preset-btn').forEach(function (btn) {
    btn.addEventListener('click', function () {
      document.querySelectorAll('.preset-btn').forEach(function (b) { b.classList.remove('active'); });
      btn.classList.add('active');
      cropRatio = ratios[btn.dataset.crop] || null;
      draw();
    });
  });

  var nameDatePreset = document.getElementById('nameDatePreset');
  if (nameDatePreset) {
    nameDatePreset.addEventListener('click', function () {
      textPosition.value = 'bottom-center';
      if (addBgBar) addBgBar.checked = true;
      if (!dateInput.value) dateInput.value = new Date().toISOString().split('T')[0];
      draw();
      nameInput.focus();
    });
  }

  downloadBtn.addEventListener('click', function () {
    if (!loaded) return;
    var a = document.createElement('a');
    a.download = 'photo_with_text.jpg';
    a.href = canvas.toDataURL('image/jpeg', 0.95);
    document.body.appendChild(a);
    a.click();
    document.body.removeChild(a);
  });

  resetBtn.addEventListener('click', function () {
    fileInput.value = '';
    nameInput.value = '';
    customText.value = '';
    dateInput.value = '';
    loaded = false;
    cropRatio = null;
    document.querySelectorAll('.preset-btn').forEach(function (b) {
      b.classList.toggle('active', b.dataset.crop === 'none');
    });
    workspace.style.display = 'none';
    dropzone.style.display = '';
  });
});
