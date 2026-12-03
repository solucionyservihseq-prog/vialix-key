/* ============================================================
   VIALIX KEY v1.13.0 - Generador de PDF mínimo (sin librerías)
   ------------------------------------------------------------
   Crea PDF de texto, rectángulos, líneas e imágenes JPEG con las
   fuentes estándar Helvetica y Helvetica-Bold (no hay que incrustar
   fuentes). Acepta tildes, ñ, ¿, ¡, °, ·, comillas y guiones
   (codificación WinAnsi). Los emojis y símbolos fuera de WinAnsi se
   reemplazan o se quitan.
   Coordenadas en puntos (1 pt = 1/72 in), origen ARRIBA a la izquierda.
   Página A4: 595 × 842 pt.
   ============================================================ */

const PdfMini = (() => {
  const ANCHO = 595.28, ALTO = 841.89;

  // Anchos de Helvetica y Helvetica-Bold (1/1000 em) para los caracteres 32–126
  const W_REG = [278,278,355,556,556,889,667,191,333,333,389,584,278,333,278,278,556,556,556,556,556,556,556,556,556,556,278,278,584,584,584,556,1015,667,667,722,722,667,611,778,722,278,500,667,556,833,722,778,667,778,722,667,611,722,667,944,667,667,611,278,278,278,469,556,333,556,556,500,556,556,278,556,556,222,222,500,222,833,556,556,556,556,333,500,278,556,500,722,500,500,500,334,260,334,584];
  const W_BOLD = [278,333,474,556,556,889,722,238,333,333,389,584,278,333,278,278,556,556,556,556,556,556,556,556,556,556,333,333,584,584,584,611,975,722,722,722,722,667,611,778,722,278,556,722,611,833,722,778,667,778,722,667,611,722,667,944,667,667,611,333,278,333,584,556,333,556,611,556,611,556,333,611,611,278,278,556,278,889,611,611,611,611,389,556,333,611,556,778,556,556,500,389,280,389,584];
  // Caracteres WinAnsi fuera de Latin-1 directo
  const ESPECIALES = { "€": 0x80, "…": 0x85, "‘": 0x91, "’": 0x92, "“": 0x93, "”": 0x94, "•": 0x95, "–": 0x96, "—": 0x97 };
  const ANCHO_ESPECIAL = { 0x80: 556, 0x85: 1000, 0x91: 222, 0x92: 222, 0x93: 333, 0x94: 333, 0x95: 350, 0x96: 556, 0x97: 1000, 0xB0: 400, 0xB7: 278, 0xBF: 611, 0xA1: 333, 0xAA: 370, 0xBA: 365 };
  const REEMPLAZOS = { "≤": "<=", "≥": ">=", "✓": "", "✔": "", "⚠": "", "×": "x", "−": "-", "≈": "~", "→": "->" };

  // Texto → códigos WinAnsi (array de números 0–255)
  function codificar(texto) {
    const out = [];
    for (const ch of String(texto == null ? "" : texto)) {
      const r = REEMPLAZOS[ch];
      if (r != null) { for (const c of r) out.push(c.charCodeAt(0)); continue; }
      if (ESPECIALES[ch]) { out.push(ESPECIALES[ch]); continue; }
      const cp = ch.codePointAt(0);
      if (cp === 10 || cp === 9) { out.push(32); continue; }
      if (cp >= 32 && cp <= 126) { out.push(cp); continue; }
      if (cp >= 0xA0 && cp <= 0xFF) { out.push(cp); continue; }
      // Otro carácter: intenta sin tilde; si no, se omite (emojis, etc.)
      const base = ch.normalize("NFD").replace(/[̀-ͯ]/g, "");
      if (base && base.length === 1 && base.charCodeAt(0) < 127 && base.charCodeAt(0) >= 32) out.push(base.charCodeAt(0));
    }
    return out;
  }

  function anchoCodigo(c, negrita) {
    const tabla = negrita ? W_BOLD : W_REG;
    if (c >= 32 && c <= 126) return tabla[c - 32];
    if (ANCHO_ESPECIAL[c]) return ANCHO_ESPECIAL[c];
    if (c >= 0xC0) {   // letras con tilde: ancho de la letra base
      const base = String.fromCharCode(c).normalize("NFD")[0].charCodeAt(0);
      if (base >= 32 && base <= 126) return tabla[base - 32];
    }
    return 556;
  }

  function medir(texto, tam, negrita) {
    return codificar(texto).reduce((s, c) => s + anchoCodigo(c, negrita), 0) * tam / 1000;
  }

  // Parte un texto en líneas que caben en "ancho"
  function partir(texto, ancho, tam, negrita) {
    const lineas = [];
    String(texto == null ? "" : texto).split("\n").forEach((parrafo) => {
      const palabras = parrafo.split(/\s+/).filter(Boolean);
      let linea = "";
      palabras.forEach((p) => {
        const prueba = linea ? linea + " " + p : p;
        if (medir(prueba, tam, negrita) <= ancho || !linea) linea = prueba;
        else { lineas.push(linea); linea = p; }
      });
      lineas.push(linea);
    });
    return lineas;
  }

  const num = (n) => (Math.round(n * 100) / 100).toString();
  const color = (c) => (c || [0, 0, 0]).map((v) => num(v / 255)).join(" ");
  const cadena = (codigos) => "(" + codigos.map((c) => {
    if (c === 40 || c === 41 || c === 92) return "\\" + String.fromCharCode(c);
    return String.fromCharCode(c);
  }).join("") + ")";

  function crear() {
    const paginas = [];
    const imagenes = [];   // { bytes, w, h }
    let actual = null;

    function nuevaPagina() {
      actual = [];
      paginas.push(actual);
      return doc;
    }

    function texto(x, y, t, o = {}) {
      const tam = o.tam || 10;
      const negrita = !!o.negrita;
      let xx = x;
      if (o.alin === "centro") xx = x - medir(t, tam, negrita) / 2;
      else if (o.alin === "der") xx = x - medir(t, tam, negrita);
      actual.push(`BT /${negrita ? "F2" : "F1"} ${num(tam)} Tf ${color(o.color)} rg ${num(xx)} ${num(ALTO - y - tam * 0.8)} Td ${cadena(codificar(t))} Tj ET`);
      return doc;
    }

    // Párrafo con ajuste de línea. Devuelve la "y" debajo del último renglón.
    function parrafo(x, y, ancho, t, o = {}) {
      const tam = o.tam || 10;
      const alto = tam * (o.interlineado || 1.3);
      partir(t, ancho, tam, !!o.negrita).forEach((l, i) => texto(x, y + i * alto, l, o));
      return y + partir(t, ancho, tam, !!o.negrita).length * alto;
    }

    function altoParrafo(ancho, t, o = {}) {
      const tam = o.tam || 10;
      return partir(t, ancho, tam, !!o.negrita).length * tam * (o.interlineado || 1.3);
    }

    function rect(x, y, w, h, o = {}) {
      const partes = [];
      if (o.relleno) partes.push(`${color(o.relleno)} rg`);
      if (o.borde) partes.push(`${color(o.borde)} RG ${num(o.grosor || 0.75)} w`);
      partes.push(`${num(x)} ${num(ALTO - y - h)} ${num(w)} ${num(h)} re ${o.relleno && o.borde ? "B" : o.relleno ? "f" : "S"}`);
      actual.push(partes.join(" "));
      return doc;
    }

    function linea(x1, y1, x2, y2, o = {}) {
      actual.push(`${color(o.color || [180, 188, 184])} RG ${num(o.grosor || 0.75)} w ${num(x1)} ${num(ALTO - y1)} m ${num(x2)} ${num(ALTO - y2)} l S`);
      return doc;
    }

    // bytes: Uint8Array de un JPEG; wpx/hpx: tamaño en píxeles
    function imagen(bytes, wpx, hpx, x, y, w, h) {
      imagenes.push({ bytes, w: wpx, h: hpx });
      actual.push(`q ${num(w)} 0 0 ${num(h)} ${num(x)} ${num(ALTO - y - h)} cm /Im${imagenes.length} Do Q`);
      return doc;
    }

    function blob() {
      const partes = [];   // strings latin1 o Uint8Array
      const offsets = [];
      let largo = 0;
      const agregar = (p) => {
        partes.push(p);
        largo += typeof p === "string" ? p.length : p.length;
      };
      const objeto = (n, cuerpo) => {
        offsets[n] = largo;
        agregar(`${n} 0 obj\n`);
        if (Array.isArray(cuerpo)) cuerpo.forEach(agregar); else agregar(cuerpo);
        agregar("\nendobj\n");
      };
      agregar("%PDF-1.4\n%\xE2\xE3\xCF\xD3\n");
      // 1 catálogo, 2 páginas, 3 F1, 4 F2, luego imágenes, luego páginas y contenidos
      const nImg0 = 5;
      const nPag0 = nImg0 + imagenes.length;
      const kids = paginas.map((_, i) => `${nPag0 + i * 2} 0 R`).join(" ");
      objeto(1, "<< /Type /Catalog /Pages 2 0 R >>");
      objeto(2, `<< /Type /Pages /Kids [${kids}] /Count ${paginas.length} >>`);
      objeto(3, "<< /Type /Font /Subtype /Type1 /BaseFont /Helvetica /Encoding /WinAnsiEncoding >>");
      objeto(4, "<< /Type /Font /Subtype /Type1 /BaseFont /Helvetica-Bold /Encoding /WinAnsiEncoding >>");
      imagenes.forEach((im, i) => {
        objeto(nImg0 + i, [
          `<< /Type /XObject /Subtype /Image /Width ${im.w} /Height ${im.h} /ColorSpace /DeviceRGB /BitsPerComponent 8 /Filter /DCTDecode /Length ${im.bytes.length} >>\nstream\n`,
          im.bytes,
          "\nendstream"
        ]);
      });
      const xobj = imagenes.length ? `/XObject << ${imagenes.map((_, i) => `/Im${i + 1} ${nImg0 + i} 0 R`).join(" ")} >>` : "";
      paginas.forEach((ops, i) => {
        const nPag = nPag0 + i * 2;
        const contenido = ops.join("\n");
        objeto(nPag, `<< /Type /Page /Parent 2 0 R /MediaBox [0 0 ${num(ANCHO)} ${num(ALTO)}] /Resources << /Font << /F1 3 0 R /F2 4 0 R >> ${xobj} >> /Contents ${nPag + 1} 0 R >>`);
        objeto(nPag + 1, `<< /Length ${contenido.length} >>\nstream\n${contenido}\nendstream`);
      });
      const total = nPag0 + paginas.length * 2;
      const inicioXref = largo;
      let xref = `xref\n0 ${total}\n0000000000 65535 f \n`;
      for (let n = 1; n < total; n++) xref += String(offsets[n]).padStart(10, "0") + " 00000 n \n";
      agregar(xref);
      agregar(`trailer\n<< /Size ${total} /Root 1 0 R >>\nstartxref\n${inicioXref}\n%%EOF`);
      // Strings → bytes latin1 (todo el contenido ya está en WinAnsi / ASCII)
      const bytes = new Uint8Array(largo);
      let pos = 0;
      partes.forEach((p) => {
        if (typeof p === "string") { for (let i = 0; i < p.length; i++) bytes[pos++] = p.charCodeAt(i) & 0xFF; }
        else { bytes.set(p, pos); pos += p.length; }
      });
      return new Blob([bytes], { type: "application/pdf" });
    }

    const doc = { ANCHO, ALTO, nuevaPagina, texto, parrafo, altoParrafo, rect, linea, imagen, blob, medir, partir };
    nuevaPagina();
    return doc;
  }

  // Imagen del mismo sitio → JPEG (fondo blanco, recortando lo transparente)
  function cargarJPEG(src, maxPx = 600) {
    return new Promise((resolve) => {
      const img = new Image();
      img.onload = () => {
        try {
          const c0 = document.createElement("canvas");
          c0.width = img.naturalWidth; c0.height = img.naturalHeight;
          const x0 = c0.getContext("2d");
          x0.drawImage(img, 0, 0);
          const d = x0.getImageData(0, 0, c0.width, c0.height).data;
          let minX = c0.width, minY = c0.height, maxX = -1, maxY = -1;
          for (let y = 0; y < c0.height; y += 2) for (let x = 0; x < c0.width; x += 2) {
            if (d[(y * c0.width + x) * 4 + 3] > 16) { if (x < minX) minX = x; if (x > maxX) maxX = x; if (y < minY) minY = y; if (y > maxY) maxY = y; }
          }
          if (maxX < 0) { minX = 0; minY = 0; maxX = c0.width - 1; maxY = c0.height - 1; }
          const w0 = maxX - minX + 1, h0 = maxY - minY + 1;
          const k = Math.min(1, maxPx / Math.max(w0, h0));
          const c = document.createElement("canvas");
          c.width = Math.max(1, Math.round(w0 * k)); c.height = Math.max(1, Math.round(h0 * k));
          const ctx = c.getContext("2d");
          ctx.fillStyle = "#FFFFFF"; ctx.fillRect(0, 0, c.width, c.height);
          ctx.drawImage(c0, minX, minY, w0, h0, 0, 0, c.width, c.height);
          const b64 = c.toDataURL("image/jpeg", 0.9).split(",")[1];
          const bin = atob(b64);
          const bytes = new Uint8Array(bin.length);
          for (let i = 0; i < bin.length; i++) bytes[i] = bin.charCodeAt(i);
          resolve({ bytes, w: c.width, h: c.height });
        } catch (e) { resolve(null); }
      };
      img.onerror = () => resolve(null);
      img.src = src;
    });
  }

  function descargar(blob, nombre) {
    const url = URL.createObjectURL(blob);
    const a = document.createElement("a");
    a.href = url;
    a.download = nombre;
    document.body.appendChild(a);
    a.click();
    a.remove();
    setTimeout(() => URL.revokeObjectURL(url), 60000);
  }

  return { crear, cargarJPEG, descargar, codificar, medir };
})();
