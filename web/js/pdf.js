import { font, height, paper, width } from './poem.js';

// A small, self-contained PDF with a standard monospaced font. All syntax is
// ASCII. User text goes into hex strings and binary streams keep byte offsets.
const hex = (n, digits) => n.toString(16).padStart(digits, '0');
const rgb = (color) => color.slice(1).match(/../g).map((c) => (parseInt(c, 16) / 255).toFixed(4)).join(' ');
const extras = '€\0‚ƒ„…†‡ˆ‰Š‹Œ\0Ž\0\0‘’“”•–—˜™š›œ\0žŸ';

function winAnsi(text) {
  let out = '';
  for (const char of text) {
    let code = char.charCodeAt(0);
    if (code < 32 || (code > 126 && code < 160) || code > 255) {
      if (!code || !extras.includes(char)) return null;
      code = 128 + extras.indexOf(char);
    }
    out += hex(code, 2);
  }
  return out;
}

// Courier lacks some scripts and emoji. Paint just those lines with browser
// fallback fonts, retaining their UTF-16 text for selection and extraction.
async function fallback(line, w) {
  const canvas = document.createElement('canvas');
  canvas.width = w * 4;
  canvas.height = 112;
  const ctx = canvas.getContext('2d');
  ctx.scale(4, 4);
  ctx.fillStyle = paper;
  ctx.fillRect(0, 0, w, 28);
  ctx.fillStyle = line.color;
  ctx.font = font(line.size);
  ctx.fillText(line.text, 2, 21);
  const image = await new Promise((resolve) => canvas.toBlob(resolve, 'image/jpeg', 1));
  if (!image) throw new Error('Could not render this line. Try text export.');
  return image;
}

export async function poemPdf(pages) {
  const objects = [];
  const add = (...parts) => objects.push(new Blob(parts));
  add('<< /Type /Catalog /Pages 2 0 R >>');
  add(''); // Filled once all page references are known.
  add('<< /Type /Font /Subtype /Type1 /BaseFont /Courier /Encoding /WinAnsiEncoding >>');
  const refs = [];
  for (const page of pages) {
    let commands = `${rgb(paper)} rg 0 0 ${width} ${height} re f\n`;
    const images = [];
    for (const line of page) {
      if (!line.text) continue;
      const { x, size, text } = line;
      const y = height - line.y;
      const encoded = winAnsi(text);
      if (encoded !== null) {
        commands += `${rgb(line.color)} rg BT /F ${size} Tf ${x} ${y} Td <${encoded}> Tj ET\n`;
      } else {
        const w = width - x;
        const image = await fallback(line, w);
        const ref = add(`<< /Type /XObject /Subtype /Image /Width ${4 * w} /Height 112 /ColorSpace /DeviceRGB /BitsPerComponent 8 /Filter /DCTDecode /Length ${image.size} >>\nstream\n`, image, '\nendstream');
        images.push(`/I${ref} ${ref} 0 R`);
        const actual = text.split('').map((c) => hex(c.charCodeAt(0), 4)).join('');
        commands += `/Span << /ActualText <feff${actual}> >> BDC\nq ${w} 0 0 28 ${x - 2} ${y - 7} cm /I${ref} Do Q\n`;
        commands += `q BT /F ${size} Tf 3 Tr ${x} ${y} Td (${' '.repeat([...text].length)}) Tj ET Q EMC\n`;
      }
    }
    const content = add(`<< /Length ${commands.length} >>\nstream\n`, commands, 'endstream');
    const id = add(`<< /Type /Page /Parent 2 0 R /MediaBox [0 0 ${width} ${height}] /Resources << /Font << /F 3 0 R >> /XObject << ${images.join(' ')} >> >> /Contents ${content} 0 R >>`);
    refs.push(id + ' 0 R');
  }
  objects[1] = new Blob([`<< /Type /Pages /Count ${refs.length} /Kids [${refs.join(' ')}] >>`]);

  const parts = ['%PDF-1.4\n'];
  let offset = parts[0].length;
  let xref = `xref\n0 ${objects.length + 1}\n0000000000 65535 f \n`;
  objects.forEach((object, index) => {
    xref += String(offset).padStart(10, '0') + ' 00000 n \n';
    const record = new Blob([index + 1 + ' 0 obj\n', object, '\nendobj\n']);
    parts.push(record);
    offset += record.size;
  });
  parts.push(xref, `trailer\n<< /Size ${objects.length + 1} /Root 1 0 R >>\nstartxref\n${offset}\n%%EOF\n`);
  return new Blob(parts, { type: 'application/pdf' });
}
