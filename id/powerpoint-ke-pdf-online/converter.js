// Konverter PPTX ke PDF berbasis teks, berjalan sepenuhnya di browser.
// File .pptx adalah arsip ZIP berisi XML; tool ini membaca teks setiap slide
// (elemen a:t) lalu menulisnya ke PDF. Gambar, tata letak, font, animasi,
// dan transisi tidak dipertahankan. Format biner lama .ppt tidak didukung.
document.addEventListener("DOMContentLoaded", function () {
  var dropzone = document.getElementById("dropzone"),
    fileInput = document.getElementById("fileInput"),
    fileInfo = document.getElementById("fileInfo"),
    fileName = document.getElementById("fileName"),
    removeBtn = document.getElementById("removeFileBtn"),
    convertBtn = document.getElementById("convertBtn"),
    errorBox = document.getElementById("errorMessage"),
    progressSection = document.getElementById("progressSection"),
    progressFill = document.getElementById("progressFill"),
    progressText = document.getElementById("progressText"),
    resultsArea = document.getElementById("resultsArea"),
    downloadBtn = document.getElementById("downloadBtn");
  var selected = null, pdfBytes = null;

  function showError(msg) { errorBox.textContent = msg; errorBox.style.display = "block"; }
  function hideError() { errorBox.style.display = "none"; }

  function pick(file) {
    if (!file) return;
    if (/\.ppt$/i.test(file.name)) {
      showError("Format .ppt lama tidak didukung. Simpan presentasi sebagai .pptx di PowerPoint, lalu coba lagi.");
      return;
    }
    if (!/\.pptx$/i.test(file.name)) {
      showError("Silakan pilih file PowerPoint .pptx yang valid.");
      return;
    }
    hideError();
    selected = file;
    fileName.textContent = file.name;
    dropzone.style.display = "none";
    fileInfo.style.display = "flex";
    convertBtn.style.display = "block";
    resultsArea.style.display = "none";
    progressSection.style.display = "none";
  }

  dropzone.addEventListener("click", function () { fileInput.click(); });
  dropzone.addEventListener("dragover", function (e) { e.preventDefault(); dropzone.style.borderColor = "#6366F1"; });
  dropzone.addEventListener("dragleave", function () { dropzone.style.borderColor = ""; });
  dropzone.addEventListener("drop", function (e) {
    e.preventDefault(); dropzone.style.borderColor = "";
    if (e.dataTransfer.files.length) pick(e.dataTransfer.files[0]);
  });
  fileInput.addEventListener("change", function () { if (fileInput.files.length) pick(fileInput.files[0]); });
  removeBtn.addEventListener("click", function () {
    selected = null; pdfBytes = null; fileInput.value = "";
    dropzone.style.display = ""; fileInfo.style.display = "none";
    convertBtn.style.display = "none"; resultsArea.style.display = "none";
  });

  function slideText(xml) {
    var doc = new DOMParser().parseFromString(xml, "application/xml");
    var paragraphs = doc.getElementsByTagNameNS("*", "p"), lines = [];
    for (var i = 0; i < paragraphs.length; i++) {
      var runs = paragraphs[i].getElementsByTagNameNS("*", "t"), line = "";
      for (var j = 0; j < runs.length; j++) line += runs[j].textContent;
      if (line.trim()) lines.push(line.trim());
    }
    return lines;
  }

  function winAnsi(text) {
    return text.replace(/[^\x09\x0A\x0D\x20-\x7E\xA0-\xFF]/g, "?");
  }

  convertBtn.addEventListener("click", async function () {
    if (!selected) return;
    hideError();
    convertBtn.disabled = true;
    convertBtn.textContent = "Memproses...";
    progressSection.style.display = "block";
    resultsArea.style.display = "none";
    try {
      progressFill.style.width = "30%";
      progressText.textContent = "Membaca file .pptx...";
      var zip = await JSZip.loadAsync(selected);
      var slideNames = Object.keys(zip.files)
        .filter(function (name) { return /^ppt\/slides\/slide\d+\.xml$/.test(name); })
        .sort(function (a, b) {
          return parseInt(a.match(/slide(\d+)/)[1], 10) - parseInt(b.match(/slide(\d+)/)[1], 10);
        });
      if (!slideNames.length) throw new Error("Tidak ditemukan slide di dalam file .pptx ini.");

      progressFill.style.width = "60%";
      progressText.textContent = "Mengekstrak teks dari " + slideNames.length + " slide...";
      var pdf = await PDFLib.PDFDocument.create();
      var font = await pdf.embedFont(PDFLib.StandardFonts.Helvetica);
      var bold = await pdf.embedFont(PDFLib.StandardFonts.HelveticaBold);

      for (var s = 0; s < slideNames.length; s++) {
        var xml = await zip.file(slideNames[s]).async("string");
        var lines = slideText(xml);
        var page = pdf.addPage([842, 595]);
        var y = 545;
        page.drawText("Slide " + (s + 1), { x: 50, y: y, size: 11, font: font, color: PDFLib.rgb(0.45, 0.45, 0.45) });
        y -= 34;
        if (!lines.length) {
          page.drawText("(Slide ini tidak berisi teks yang dapat diekstrak.)",
            { x: 50, y: y, size: 13, font: font, color: PDFLib.rgb(0.3, 0.3, 0.3) });
        }
        for (var i = 0; i < lines.length; i++) {
          var size = i === 0 ? 24 : 14, useFont = i === 0 ? bold : font;
          var words = winAnsi(lines[i]).split(/\s+/), current = "", wrapped = [];
          words.forEach(function (word) {
            var trial = current ? current + " " + word : word;
            if (useFont.widthOfTextAtSize(trial, size) > 742 && current) {
              wrapped.push(current); current = word;
            } else current = trial;
          });
          if (current) wrapped.push(current);
          for (var w = 0; w < wrapped.length; w++) {
            if (y < 50) { page = pdf.addPage([842, 595]); y = 545; }
            page.drawText(wrapped[w], { x: 50, y: y, size: size, font: useFont, color: PDFLib.rgb(0.1, 0.1, 0.1) });
            y -= size + 10;
          }
          y -= 6;
        }
      }

      progressFill.style.width = "100%";
      progressText.textContent = "Membuat PDF...";
      pdfBytes = await pdf.save();
      progressSection.style.display = "none";
      resultsArea.style.display = "block";
      resultsArea.scrollIntoView({ behavior: "smooth" });
    } catch (err) {
      progressSection.style.display = "none";
      showError("Konversi gagal: " + err.message);
    } finally {
      convertBtn.disabled = false;
      convertBtn.textContent = "Ubah ke PDF";
    }
  });

  downloadBtn.addEventListener("click", function () {
    if (!pdfBytes || !selected) return;
    var blob = new Blob([pdfBytes], { type: "application/pdf" });
    var a = document.createElement("a");
    a.href = URL.createObjectURL(blob);
    a.download = selected.name.replace(/\.[^.]+$/, "") + ".pdf";
    document.body.appendChild(a); a.click(); a.remove();
    setTimeout(function () { URL.revokeObjectURL(a.href); }, 2000);
  });
});
