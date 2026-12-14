---
id: 3t9m0z
title: "Gym-bro: escribir en Life data al tocar Terminar (encender ^qved01) y que una falla se vea en la app y en el log"
label: FIX
date: 2026-12-14
showDate: true
done: false
created: 2026-12-14T15:46:27-03:00
---
QUÉ PASA
Sale del CHECK ^s69zgn (14/12). El FIX ^qved01 (4/12) quedó construido en la rama memo/life-data-on-finish (worktree ~/Documents/Projects/gym-bro/.worktrees/life-data-on-finish, commit 7e287bc), pero nunca se mergeó a main ni se cambió el job de launchd. Gym-bro.md sigue recibiendo la sesión recién a las 04:05 del día siguiente.
No se perdió nada: la sesión de piernas del 10/12 (20:56 a 21:55) está en la base y en Gym-bro.md, escrita el 11/12 a las 04:05. El 10/12 a las 22:00 todavía no le tocaba.
A Life data no escribe el iPhone sino la Mac: com.martinmana.gym-bro.lifedata → scripts/lifedata.sh → lifedata.mjs (lee Neon y escribe en Drive). Si falla, solo queda una línea en ~/Library/Logs/gym-bro-lifedata.log (ej. 30/11 "Error: write CONNECT_TIMEOUT"); en la app no se ve nada.
Además: la sesión del 12/12 quedó abierta hasta hoy 14/12 12:32 (ahí se cargaron los 9 sets de bíceps y se terminó). Mañana a las 04:05 el bloque del 12/12 se vuelve a escribir con "duration: 2514min".

CÓMO VERLO
- git -C ~/Documents/Projects/gym-bro log main..memo/life-data-on-finish → 2 commits que main no tiene.
- launchctl print gui/$(id -u)/com.martinmana.gym-bro.lifedata → sigue a las 04:05, sin --live.
- tail ~/Library/Logs/gym-bro-lifedata.log → una sola corrida por día, a las 04:05.
- Terminar una sesión: Gym-bro.md no cambia hasta las 04:05.

FIX
1. Mergear memo/life-data-on-finish a main. Mergea sin conflictos con el main de hoy (e40075e) y en una prueba pasaron los 304 tests. Revisar que el modo --live escriba también las notas por serie que entraron hoy.
2. Instalar el plist nuevo (scripts/com.martinmana.gym-bro.lifedata.plist: cada 60 s con --live) con bootout + bootstrap, como dice el comentario del plist.
3. Que una falla nunca sea silenciosa:
- En el log: una línea con fecha, hora y motivo por cada intento que falla, y otra cuando se recupera.
- En la app: después de Terminar, un aviso chico con el estado de Life data de esa sesión: "Life data: escrito 21:56", "Life data: esperando a la Mac" o "Life data: no se pudo escribir (motivo)". El mismo estado en Historial, en cada sesión. La Mac tiene que dejar el resultado en un lugar que la app pueda leer (por ejemplo, una tabla en la base).
4. Una sesión que queda abierta días y se termina después (como la del 12/12): que la duración no salga en miles de minutos (usar la hora del último set) y que el bloque siga en su día.
Mantener la regla de Life data: solo se agrega al final, y el último bloque de una fecha es el que vale.

LISTO CUANDO
- La sesión de hoy (14/12, 12:32 a 13:38) está en Gym-bro.md.
- Termino una sesión y en uno o dos minutos su bloque está en Gym-bro.md y la app dice "escrito".
- Sin internet en la Mac, o con Drive cerrado: la app dice que está esperando o que no se pudo, el log tiene la línea con el motivo, y el bloque se escribe solo cuando vuelve.
- Una segunda sesión el mismo día agrega un bloque con las dos y no pisa la primera.
- El bloque del 12/12 no dice 2514 min.

TEST
- Sesión de prueba en una base local, terminada: el bloque aparece en una carpeta Life data de prueba en menos de 2 minutos.
- Base inaccesible (URL mala): la app muestra "no se pudo escribir", el log tiene la línea, y cuando se arregla se escribe sola.
- Mac dormida al terminar: la app dice "esperando a la Mac" y se escribe al despertar.
- Dos sesiones el mismo día: un bloque con sessions: 2.
- Sesión abierta 2 días y terminada después: duración hasta el último set.
- Nunca probar contra la base de producción ni contra la carpeta Life data real.
