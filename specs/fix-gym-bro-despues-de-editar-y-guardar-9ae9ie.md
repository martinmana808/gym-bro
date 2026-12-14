---
id: 9ae9ie
title: "Gym-bro: después de editar y guardar un ejercicio, ir al próximo SIN terminar (no al siguiente de la lista)"
label: FIX
date: 2026-12-14
showDate: true
done: false
from: 2026-12-11
created: 2026-12-10T21:24:08-03:00
---
PROBLEMA (10/12, en el gym)
En modo edición (la grilla de ejercicios donde cambio lo hecho o actualizo sets), cuando corrijo un ejercicio y toco guardar, la app salta al ejercicio siguiente de la lista, aunque ese ya esté hecho. Tengo que buscar a mano dónde estaba.

COMPORTAMIENTO ESPERADO
- Al guardar una edición, volver al ejercicio en el que estaba trabajando antes de entrar a editar.
- Si no había ninguno en curso, ir al primer ejercicio NO terminado de la sesión (saltear todos los que ya están completos).
- Si ya están todos hechos, volver a la vista de la sesión (o la pantalla de terminar sesión), no a un ejercicio cualquiera.
- Editar un ejercicio ya hecho nunca debe cambiar el orden ni marcar nada como pendiente.

TEST
- Sesión con ejercicios 1-3 hechos y el 4 en curso: edito el 1, guardo → vuelvo al 4.
- Ejercicios 1, 2 y 4 hechos, 3 no: edito el 1, guardo → voy al 3.
- Todos hechos: edito el 2, guardo → vista de la sesión, sin saltar a otro ejercicio.
- Offline: editar y guardar sin internet funciona igual y sincroniza después.
- La escritura en Life data (Gym-bro.md) refleja la edición.
