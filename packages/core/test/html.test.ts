import { describe, expect, it } from 'vitest'

import { sanitizeProductHtml } from '../src/html'

describe('sanitizeProductHtml', () => {
  it('păstrează formatarea folosită în descrieri', () => {
    const html = '<h3>Detalii</h3><p><strong>Dulap</strong> <em>uscat</em></p><ul><li>4 m</li></ul><table><tbody><tr><td colspan="2">x</td></tr></tbody></table>'
    expect(sanitizeProductHtml(html)).toBe(html)
  })

  it('scoate scripturile, stilurile, atributele și linkurile periculoase', () => {
    expect(sanitizeProductHtml('<p onclick="x()" style="color:red">Text<script>alert(1)</script></p>')).toBe('<p>Text</p>')
    expect(sanitizeProductHtml('<a href="javascript:alert(1)">aici</a>')).toBe('<a>aici</a>')
    expect(sanitizeProductHtml('<a href="https://exemplu.ro" target="_blank">site</a>')).toBe('<a href="https://exemplu.ro">site</a>')
  })

  it('transformă echivalentele vechi și titlurile în h3', () => {
    expect(sanitizeProductHtml('<h2>Titlu</h2><p><b>a</b> <i>b</i></p>')).toBe('<h3>Titlu</h3><p><strong>a</strong> <em>b</em></p>')
  })

  it('întoarce gol când nu rămâne text', () => {
    expect(sanitizeProductHtml('<p><br></p><p>&nbsp;</p>')).toBe('')
    expect(sanitizeProductHtml(null)).toBe('')
  })

  it('div: paragraf când stă singur; scos în paragraf, listă, celulă, titlu sau când cuprinde blocuri', () => {
    expect(sanitizeProductHtml('<div>Linia 1</div><div>Linia 2</div>')).toBe('<p>Linia 1</p><p>Linia 2</p>')
    expect(sanitizeProductHtml('<div><p>a</p><p>b</p></div>')).toBe('<p>a</p><p>b</p>')
    expect(sanitizeProductHtml('<div><div>a</div><div>b</div></div>')).toBe('<p>a</p><p>b</p>')
    expect(sanitizeProductHtml('<ul><li><div>x</div></li></ul>')).toBe('<ul><li>x</li></ul>')
    expect(sanitizeProductHtml('<table><tr><td><div>c</div></td></tr></table>')).toBe('<table><tr><td>c</td></tr></table>')
    expect(sanitizeProductHtml('<h2><div>Titlu</div></h2>')).toBe('<h3>Titlu</h3>')
    expect(sanitizeProductHtml('<p><strong><div>gros</div></strong></p>')).not.toMatch(/<p>[^]*<p>/)
  })

  it('păstrează ieșirea Tiptap pentru tabele (fără colgroup și stiluri)', () => {
    const tiptap =
      '<table style="min-width: 50px"><colgroup><col style="min-width: 25px"><col style="min-width: 25px"></colgroup><tbody>' +
      '<tr><th colspan="1" rowspan="1"><p>Grosime</p></th><th colspan="1" rowspan="1"><p>Preț</p></th></tr>' +
      '<tr><td colspan="1" rowspan="1"><p>5 cm</p></td><td colspan="1" rowspan="1"><p>10 lei</p></td></tr></tbody></table>'
    expect(sanitizeProductHtml(tiptap)).toBe(
      '<table><tbody><tr><th colspan="1" rowspan="1"><p>Grosime</p></th><th colspan="1" rowspan="1"><p>Preț</p></th></tr>' +
        '<tr><td colspan="1" rowspan="1"><p>5 cm</p></td><td colspan="1" rowspan="1"><p>10 lei</p></td></tr></tbody></table>',
    )
  })

  it('o lipire din Word: fără clase, stiluri, span-uri și etichete o:p', () => {
    const word =
      '<p class=MsoNormal style="margin:0"><b><span lang=RO style="font-size:12pt">Titlu<o:p></o:p></span></b></p>' +
      '<div class=WordSection1><p class=MsoListParagraph style="mso-list:l0">• rând</p></div>'
    expect(sanitizeProductHtml(word)).toBe('<p><strong>Titlu</strong></p><p>• rând</p>')
  })

  it('păstrează linkurile din site („/produs/…”), dar nu pe cele „//altul”', () => {
    expect(sanitizeProductHtml('<p><a href="/produs/dulap">dulap</a> <a href="//rau.ro">x</a></p>')).toBe(
      '<p><a href="/produs/dulap">dulap</a> <a>x</a></p>',
    )
  })
})
