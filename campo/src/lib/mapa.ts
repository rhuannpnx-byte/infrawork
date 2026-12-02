/**
 * O link que abre o app de mapas do aparelho num ponto: `geo:` no Android (abre o app de mapas que o operador usa),
 * o Mapas da Apple no iPhone e o Google Maps na web nos demais (computador, navegador sem `geo:`).
 */
export function linkDoMapa(
  ponto: { lat: number; lng: number },
  rotulo: string,
  userAgent: string,
): string {
  const lat = ponto.lat.toFixed(6)
  const lng = ponto.lng.toFixed(6)
  const nome = encodeURIComponent(rotulo)
  if (/iPhone|iPad|iPod/i.test(userAgent)) return `https://maps.apple.com/?ll=${lat},${lng}&q=${nome}`
  if (/Android/i.test(userAgent)) return `geo:${lat},${lng}?q=${lat},${lng}(${nome})`
  return `https://www.google.com/maps/search/?api=1&query=${lat},${lng}`
}
