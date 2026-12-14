---
id: 48fyuz
title: "Gym-bro: notas por serie (no por ejercicio)"
label: BUILD
date: 2026-12-15
showDate: true
done: false
created: 2026-12-14T13:10:39-03:00
---
POR QUÉ (14/12, dicho por Martin)
Hoy la nota es por ejercicio. Necesito una nota corta por SERIE, de esa sesión. Ej: serie 1 "inclinado, no había banco plano libre", serie 2 "plano".

QUÉ
- Cada serie de cada sesión puede tener su propia nota corta (opcional, una línea).
- La nota es de esa serie en esa sesión: no se copia a la próxima sesión.
- Cargarla rápido con las manos ocupadas: un toque en la serie abre un campo de una línea; guardar con un toque.
- Mostrar un iconito en la serie que tiene nota; tocarlo la muestra.
- La nota por ejercicio actual: migrarla o dejarla como nota general del ejercicio (decidir en el build, sin perder datos).

ESTILO
Monochrome on colour, botones grandes, sin zoom al tocar. Offline-first como el resto de la app.

TEST
- Serie 1 con nota "inclinado", serie 2 sin nota → se ven así en la sesión.
- Sesión siguiente del mismo ejercicio: las series arrancan sin nota.
- Sin internet: se guarda y sincroniza después.
- Gym-bro.md en Life data muestra la nota al lado de la serie.
