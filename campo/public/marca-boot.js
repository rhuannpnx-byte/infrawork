// Identidade visual da empresa antes da primeira pintura (arquivo externo: a CSP não aceita script embutido).
// Mesma chave e mesma regra de src/lib/marca/local.ts (aplicarMarca); o arquivo é igual no web e no app de campo.
;(function () {
  var g = null
  try {
    g = JSON.parse(localStorage.getItem('infrawork.marca') || 'null')
  } catch (e) {
    g = null
  }
  if (!g || g.v !== 1) return
  var m = g.marca
  function link(seletor, valor) {
    var els = document.querySelectorAll(seletor)
    for (var i = 0; i < els.length; i++) {
      var el = els[i]
      if (!el.hasAttribute('data-padrao')) el.setAttribute('data-padrao', el.getAttribute('href') || '')
      el.setAttribute('href', valor || el.getAttribute('data-padrao') || '')
    }
  }
  if (m) {
    var estilo = document.createElement('style')
    estilo.id = 'marca-css'
    estilo.textContent = m.css
    document.head.appendChild(estilo)
    document.title = m.nome
    link('link[rel~="icon"]', m.favicon)
    link('link[rel="apple-touch-icon"]', m.pasta + '/icone-180.png')
    var titulo = document.querySelector('meta[name="apple-mobile-web-app-title"]')
    if (titulo) {
      titulo.setAttribute('data-padrao', titulo.getAttribute('content') || '')
      titulo.setAttribute('content', m.nomeCurto)
    }
  }
  if (g.slug) link('link[rel="manifest"]', '/e/' + g.slug + '/manifest.webmanifest')
})()
