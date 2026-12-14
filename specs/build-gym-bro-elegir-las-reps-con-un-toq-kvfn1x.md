---
id: kvfn1x
title: "Gym-bro: elegir las reps con un toque, centrado en el objetivo (sin dropdown)"
label: BUILD
date: 2026-12-14
showDate: true
done: false
from: 2026-12-11
created: 2026-12-10T21:48:54-03:00
---
POR QUÉ (10/12, en el gym)
Voy al fallo en las series, así que las reps reales casi nunca son exactamente las planeadas. Abrir un dropdown y bajar hasta el número es lento con las manos ocupadas.

QUÉ
Al cargar las reps de una serie, mostrar una fila de números grandes para tocar, con el objetivo en el MEDIO y seleccionado por defecto:
  10 · 11 · [12] · 13 · 14
- Un toque en un número = ese es el valor. Sin dropdown, sin teclado.
- Si hice menos o más que lo que se ve, deslizar la fila (o flechas a los costados) para ver 8, 9… o 15, 16…
- El objetivo de la serie (el target del plan) siempre va al centro.
- Si ya cargué esa serie, el centro es lo que cargué (para editar rápido).
- Mismo patrón para el peso (kg) si sirve: el peso de la serie anterior en el centro, ± saltos de 2,5 / 5.

ESTILO
Botones grandes para el dedo, monochrome on colour, sin zoom al tocar (mismo fix de pinch del 5/12). Offline-first como el resto de la app.

TEST
- Target 12: aparece 10 11 [12] 13 14, toco 13 → se guarda 13.
- Hice 7: deslizo la fila y toco 7.
- Editar una serie ya cargada con 11: el centro es 11.
- Sin internet: se guarda igual y sincroniza después; Gym-bro.md en Life data refleja las reps reales.
