// xlsx 첫 시트를 문자열 표로 읽는다. xlsx는 XML을 묶은 zip 파일이다.
import { inflateRawSync } from 'node:zlib';

function unzip(buffer) {
  const end = buffer.lastIndexOf(Buffer.from('PK\x05\x06', 'latin1'));
  if (end < 0) throw new Error('xlsx 파일이 아닙니다.');
  const files = new Map();
  let offset = buffer.readUInt32LE(end + 16);
  for (let left = buffer.readUInt16LE(end + 10); left > 0; left -= 1) {
    const [method, size] = [buffer.readUInt16LE(offset + 10), buffer.readUInt32LE(offset + 20)];
    const [name, extra, comment] = [28, 30, 32].map((at) => buffer.readUInt16LE(offset + at));
    const local = buffer.readUInt32LE(offset + 42);
    const start = local + 30 + buffer.readUInt16LE(local + 26) + buffer.readUInt16LE(local + 28);
    const body = buffer.subarray(start, start + size);
    files.set(buffer.toString('utf8', offset + 46, offset + 46 + name), () => (method === 0 ? body : inflateRawSync(body)).toString('utf8'));
    offset += 46 + name + extra + comment;
  }
  return files;
}

const ENTITIES = { lt: '<', gt: '>', amp: '&', quot: '"', apos: "'" };
const textOf = (xml) => [...xml.matchAll(/<t(?:\s[^>]*)?>([^<]*)<\/t>/g)].map((match) => match[1]).join('').replace(/&(\w+);/g, (whole, name) => ENTITIES[name] ?? whole).trim();

export function readRows(buffer) {
  const files = unzip(buffer);
  const shared = [...(files.get('xl/sharedStrings.xml')?.() ?? '').matchAll(/<si>([\s\S]*?)<\/si>/g)].map((match) => textOf(match[1]));
  const sheet = files.get('xl/worksheets/sheet1.xml')();
  return [...sheet.matchAll(/<row[^>]*>([\s\S]*?)<\/row>/g)].map(([, row]) => {
    const cells = [];
    for (const [, attributes, body = ''] of row.matchAll(/<c\s([^>]*?)(?:\/>|>([\s\S]*?)<\/c>)/g)) {
      const column = [.../r="([A-Z]+)/.exec(attributes)[1]].reduce((sum, letter) => sum * 26 + letter.charCodeAt(0) - 64, 0) - 1;
      const value = /<v>([^<]*)<\/v>/.exec(body)?.[1] ?? '';
      cells[column] = /t="s"/.test(attributes) ? shared[value] : /t="inlineStr"/.test(attributes) ? textOf(body) : value;
    }
    return Array.from(cells, (cell) => cell ?? '');
  });
}
