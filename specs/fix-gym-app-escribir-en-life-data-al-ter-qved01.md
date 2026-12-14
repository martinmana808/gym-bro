---
id: qved01
title: "Gym app: escribir en Life data al terminar cada sesión, no a las"
label: FIX
date: 2026-12-04
time: "04:00"
done: false
created: 2026-12-04T15:16:21-03:00
---
Al tocar "terminar sesión", la app escribe el bloque de esa sesión en Gym-bro.md al instante (offline: queda en cola y se sube al volver la conexión).
Si hay una segunda sesión el mismo día, se agrega como un segundo bloque con su propia hora; no pisa la primera.
Mantener la regla de Life data: log completo + una línea resumen por día que se actualiza sola.
