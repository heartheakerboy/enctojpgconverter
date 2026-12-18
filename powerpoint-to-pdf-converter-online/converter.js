/* PowerPoint (.pptx) to PDF — honest scope:
   A .pptx file is a ZIP of XML parts. This tool unzips it in the browser,
   reads the text of each slide (ppt/slides/slideN.xml), and writes one PDF
   page per slide with that text. It does NOT reproduce slide layout,
   images, charts, fonts or animations — for a pixel-perfect PDF, export
   from PowerPoint itself. The old binary .ppt format cannot be read here. */
document.addEventListener('DOMContentLoaded', function () {
  var dropzone = document.getElementById('dropzone');
  var fileInput = document.getElementById('fileInput');
  var fileInfo = document.getElementById('fileInfo');
  var fileName = document.getElementById('fileName');
  var removeBtn = document.getElementById('removeFileBtn');
  var convertBtn = document.getElementById('convertBtn');
  var errorBox = document.getElementById('errorMessage');
  var progressSection = document.getElementById('progressSection');
  var progressFill = document.getElementById('progressFill');
  var progressText = document.getElementById('progressText');
  var resultsArea = document.getElementById('resultsArea');
  var downloadBtn = document.getElementById('downloadBtn');
  var selected = null;
  var pdfBytes = null;

  function showError(msg) { errorBox.textContent = msg; errorBox.style.display = 'block'; }
  function hideError() { errorBox.style.display = 'none'; }

  function pick(file) {
    hideError();
    if (!file) return;
    if (/\.ppt$/i.test(file.name)) {
      showError('The old .ppt format cannot be read in the browser. Open it in PowerPoint and save it as .pptx first, or export a PDF directly from PowerPoint.');
      return;
    }
    if (!/\.pptx$/i.test(file.name)) {
      showError('Please select a PowerPoint .pptx file.');
      return;
    }
    selected = file;
    pdfBytes = null;
    fileName.textContent = file.name;
    dropzone.style.display = 'none';
    fileInfo.style.display = 'flex';
    convertBtn.style.display = 'block';
    resultsArea.style.display = 'none';
    progressSection.style.display = 'none';
  }

  dropzone.addEventListener('click', function () { fileInput.click(); });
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
    pdfBytes = null;
    fileInput.value = '';
    dropzone.style.display = '';
    fileInfo.style.display = 'none';
    convertBtn.style.display = 'none';
    resultsArea.style.display = 'none';
    hideError();
  });

  /* --- Minimal ZIP reader (stored + deflate entries) --- */
  async function unzipEntries(buffer) {
    var view = new DataView(buffer);
    var bytes = new Uint8Array(buffer);
    /* Find End Of Central Directory record. */
    var eocd = -1;
    for (var i = bytes.length - 22; i >= 0 && i > bytes.length - 66000; i--) {
      if (view.getUint32(i, true) === 0x06054b50) { eocd = i; break; }
    }
    if (eocd < 0) throw new Error('This does not look like a valid .pptx file (no ZIP directory found).');
    var count = view.getUint16(eocd + 10, true);
    var offset = view.getUint32(eocd + 16, true);
    var entries = {};
    var decoder = new TextDecoder();
    for (var n = 0; n < count; n++) {
      if (view.getUint32(offset, true) !== 0x02014b50) break;
      var method = view.getUint16(offset + 10, true);
      var compSize = view.getUint32(offset + 20, true);
      var nameLen = view.getUint16(offset + 28, true);
      var extraLen = view.getUint16(offset + 30, true);
      var commentLen = view.getUint16(offset + 32, true);
      var localOffset = view.getUint32(offset + 42, true);
      var name = decoder.decode(bytes.slice(offset + 46, offset + 46 + nameLen));
      var localNameLen = view.getUint16(localOffset + 26, true);
      var localExtraLen = view.getUint16(localOffset + 28, true);
      var dataStart = localOffset + 30 + localNameLen + localExtraLen;
      entries[name] = { method: method, data: bytes.slice(dataStart, dataStart + compSize) };
      offset += 46 + nameLen + extraLen + commentLen;
    }
    return entries;
  }

  async function entryText(entry) {
    if (entry.method === 0) return new TextDecoder().decode(entry.data);
    if (entry.method === 8) {
      if (typeof DecompressionStream === 'undefined') {
        throw new Error('This browser cannot decompress .pptx files. Please try a current version of Chrome, Edge, Firefox or Safari.');
      }
      var stream = new Blob([entry.data]).stream().pipeThrough(new DecompressionStream('deflate-raw'));
      return await new Response(stream).text();
    }
    throw new Error('Unsupported compression inside this .pptx file.');
  }

  /* Slide order comes from presentation.xml + its relationships; fall back
     to sorting slide file names numerically. */
  async function slideOrder(entries) {
    try {
      var pres = await entryText(entries['ppt/presentation.xml']);
      var rels = await entryText(entries['ppt/_rels/presentation.xml.rels']);
      var relMap = {};
      var relRe = /Id="([^"]+)"[^>]*Target="([^"]+)"/g, m;
      while ((m = relRe.exec(rels))) relMap[m[1]] = m[2];
      var order = [];
      var idRe = /<p:sldId[^>]*r:id="([^"]+)"/g;
      while ((m = idRe.exec(pres))) {
        var target = relMap[m[1]];
        if (target) order.push('ppt/' + target.replace(/^\//, '').replace(/^ppt\//, ''));
      }
      if (order.length) return order;
    } catch (e) { /* fall through to file-name order */ }
    return Object.keys(entries)
      .filter(function (k) { return /^ppt\/slides\/slide\d+\.xml$/.test(k); })
      .sort(function (a, b) {
        return parseInt(a.match(/(\d+)/)[1], 10) - parseInt(b.match(/(\d+)/)[1], 10);
      });
  }

  function slideParagraphs(xml) {
    var doc = new DOMParser().parseFromString(xml, 'application/xml');
    var paras = doc.getElementsByTagName('a:p');
    var lines = [];
    for (var i = 0; i < paras.length; i++) {
      var runs = paras[i].getElementsByTagName('a:t');
      var text = '';
      for (var j = 0; j < runs.length; j++) text += runs[j].textContent;
      text = text.trim();
      if (text) lines.push(text);
    }
    return lines;
  }

  /* pdf-lib standard fonts only support WinAnsi characters. */
  function winAnsi(text) {
    return text.replace(/[^\x20-\x7E\xA0-\xFF]/g, function (ch) {
      var map = { '‘': "'", '’': "'", '“': '"', '”': '"', '–': '-', '—': '-', '…': '...', '•': '-', '₹': 'Rs. ' };
      return map[ch] || '';
    });
  }

  convertBtn.addEventListener('click', async function () {
    if (!selected) return;
    hideError();
    convertBtn.disabled = true;
    convertBtn.textContent = 'Reading slides...';
    progressSection.style.display = 'block';
    resultsArea.style.display = 'none';
    try {
      progressFill.style.width = '20%';
      progressText.textContent = 'Opening the .pptx file...';
      var entries = await unzipEntries(await selected.arrayBuffer());
      var order = await slideOrder(entries);
      if (!order.length) throw new Error('No slides were found in this file. Is it a real .pptx presentation?');

      var slides = [];
      for (var s = 0; s < order.length; s++) {
        progressFill.style.width = (20 + 60 * (s + 1) / order.length) + '%';
        progressText.textContent = 'Reading slide ' + (s + 1) + ' of ' + order.length + '...';
        var entry = entries[order[s]];
        slides.push(entry ? slideParagraphs(await entryText(entry)) : []);
      }

      progressText.textContent = 'Building the PDF...';
      var pdf = await PDFLib.PDFDocument.create();
      var font = await pdf.embedFont(PDFLib.StandardFonts.Helvetica);
      var bold = await pdf.embedFont(PDFLib.StandardFonts.HelveticaBold);
      var pageW = 960, pageH = 540, margin = 56, maxWidth = pageW - margin * 2;

      slides.forEach(function (lines, index) {
        var page = pdf.addPage([pageW, pageH]);
        var y = pageH - margin;
        page.drawText('Slide ' + (index + 1) + ' of ' + slides.length, {
          x: margin, y: pageH - 32, size: 11, font: font, color: PDFLib.rgb(0.55, 0.55, 0.55)
        });
        if (!lines.length) {
          page.drawText('(This slide has no readable text - it may contain only images or charts.)', {
            x: margin, y: y - 24, size: 15, font: font, color: PDFLib.rgb(0.4, 0.4, 0.4)
          });
          return;
        }
        lines.forEach(function (line, li) {
          var isTitle = li === 0;
          var size = isTitle ? 30 : 17;
          var useFont = isTitle ? bold : font;
          var words = winAnsi(line).split(/\s+/);
          var current = '';
          var wrapped = [];
          words.forEach(function (word) {
            var trial = current ? current + ' ' + word : word;
            if (useFont.widthOfTextAtSize(trial, size) > maxWidth && current) {
              wrapped.push(current);
              current = word;
            } else current = trial;
          });
          if (current) wrapped.push(current);
          wrapped.forEach(function (w) {
            if (y < margin + size) {
              page = pdf.addPage([pageW, pageH]);
              y = pageH - margin;
              page.drawText('Slide ' + (index + 1) + ' (continued)', {
                x: margin, y: pageH - 32, size: 11, font: font, color: PDFLib.rgb(0.55, 0.55, 0.55)
              });
            }
            y -= size + 8;
            page.drawText(w, { x: margin, y: y, size: size, font: useFont, color: PDFLib.rgb(0.12, 0.12, 0.12) });
          });
          y -= isTitle ? 14 : 6;
        });
      });

      pdfBytes = await pdf.save();
      progressFill.style.width = '100%';
      progressSection.style.display = 'none';
      resultsArea.style.display = 'block';
      resultsArea.scrollIntoView({ behavior: 'smooth' });
    } catch (err) {
      progressSection.style.display = 'none';
      showError(err.message || 'Conversion failed. Please try another .pptx file.');
    } finally {
      convertBtn.disabled = false;
      convertBtn.textContent = 'Convert to PDF';
    }
  });

  downloadBtn.addEventListener('click', function () {
    if (!pdfBytes || !selected) return;
    var blob = new Blob([pdfBytes], { type: 'application/pdf' });
    var url = URL.createObjectURL(blob);
    var a = document.createElement('a');
    a.href = url;
    a.download = selected.name.replace(/\.pptx$/i, '') + '-slides.pdf';
    document.body.appendChild(a);
    a.click();
    document.body.removeChild(a);
    setTimeout(function () { URL.revokeObjectURL(url); }, 1000);
  });
});
