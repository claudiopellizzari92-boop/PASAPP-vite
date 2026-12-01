// api/_novedades.js — Lista de novedades de la app Porta al Sole
// (el "_" al inicio hace que Vercel NO lo publique como dirección; solo lo usan novedades.js y daily.js)
//
// CÓMO AGREGAR UNA NOVEDAD: copia un bloque, súbele el id en 1 (el más alto va arriba) y escribe:
//   para:  'todos' | 'tecnico' (Ricardo) | 'supervisor' (Claudio)
//   puntos: frases cortas, en lenguaje simple

export const NOVEDADES = [
  {
    id: 21,
    fecha: '2026-12-01',
    para: 'todos',
    titulo: 'Inicio más claro',
    puntos: [
      'Arriba sale «Hoy»: una fila por casa con todo lo de hoy (revisiones entre huéspedes y tareas urgentes o vencidas), sin repetir.',
      'Ricardo toca «Revisar» en cada casa; al terminar, la casa queda como «✓ Revisada».',
      'El Resumen del día ahora es corto; «Ver completo» lo abre entero.',
      'Próximos días en una línea por día, y Actividad reciente y Tareas por casa quedan plegadas: tócalas para abrirlas.',
    ],
  },
  {
    id: 20,
    fecha: '2026-12-01',
    para: 'todos',
    titulo: 'La app funciona sin señal',
    puntos: [
      'Si te quedas sin señal en una casa, puedes seguir: crear tareas con fotos, marcarlas como hechas, agregar notas y fotos.',
      'Arriba aparece «Sin señal · N cambios guardados en el teléfono». Se suben solos cuando vuelve la señal.',
      'Las listas que ya viste con señal se pueden consultar sin señal, y la app abre aunque no haya internet.',
      'Si cierras sesión, los cambios que no se hayan subido esperan hasta que vuelvas a entrar.',
    ],
  },
  {
    id: 19,
    fecha: '2026-12-01',
    para: 'todos',
    titulo: 'Avisos en el celular',
    puntos: [
      'En el Inicio aparece «Avisos en este celular»: toca «Activar avisos» y acepta el permiso.',
      'Ricardo recibe cada mañana a las 7 el resumen del día: revisiones entre huéspedes, PIN para cambiar y tareas vencidas.',
      'Los dos reciben un aviso si llega un huésped a una casa que tiene una tarea urgente abierta.',
      'Claudio recibe un aviso cuando se completa una tarea urgente.',
      'En iPhone, primero hay que instalar la app (Compartir → Agregar a inicio).',
    ],
  },
  {
    id: 18,
    fecha: '2026-12-01',
    para: 'todos',
    titulo: 'Ficha de equipos por casa',
    puntos: [
      'En cada unidad hay una pestaña nueva «Equipos».',
      'Ahí se cargan los A/C, el calentador y los electrodomésticos: dónde están, marca, modelo, número de serie, fecha de compra y garantía.',
      'Saca una foto de la placa del equipo: así se pide el repuesto correcto sin ir a mirarla.',
      'La app avisa cuando una garantía está por vencer (en Unidades → Resumen general).',
    ],
  },
  {
    id: 17,
    fecha: '2026-12-01',
    para: 'todos',
    titulo: 'Revisión entre huéspedes',
    puntos: [
      'En el Inicio aparece «Revisión entre huéspedes · hoy» con las casas que tienen salida, entrada o cambio de huésped.',
      'Toca «Revisar» y marca cada punto con ✓ (bien) o ✗ (falla): A/C, agua, fugas, luces, electrodomésticos, puerta…',
      'Si algo falla, escribe qué pasa: la app crea sola la tarea de reparación (y la marca urgente si lo indicas).',
      'Al terminar, la verificación del día queda completada con el resultado escrito.',
    ],
  },
  {
    id: 16,
    fecha: '2026-12-01',
    para: 'todos',
    titulo: 'La app ya no se queda dormida',
    puntos: [
      'El servidor de la app se mudó a un lugar más rápido: ya no hay que esperar a que «despierte» al abrirla.',
      'Ahora se pueden subir facturas en PDF (además de fotos), aunque pesen varios MB.',
      'Todo lo demás sigue igual: tus tareas, registros y fotos están donde siempre.',
    ],
  },
  {
    id: 15,
    fecha: '2026-12-01',
    para: 'supervisor',
    titulo: 'Copias de seguridad automáticas',
    puntos: [
      'Cada domingo la app guarda una copia de toda la base de datos (tareas, registros, reservas, gastos, facturas, accesos…), fuera de Supabase.',
      'Se guardan las últimas 8 semanas.',
      'En Más → Usuarios → «Copias de seguridad» puedes ver las copias, hacer una en el momento y descargarlas.',
    ],
  },
  {
    id: 14,
    fecha: '2026-12-01',
    para: 'todos',
    titulo: 'PIN nuevo cada mes en las casas',
    puntos: [
      'Cada mes la app genera un PIN nuevo al azar para la puerta de cada casa.',
      'En el Inicio aparece «PIN del mes»: qué casas cambiar hoy y el PIN nuevo de cada una.',
      'La app sugiere el día: el primero en que la casa queda libre, para no dejar afuera a ningún huésped.',
      'Después de ponerlo en la cerradura, toca «Ya lo cambié»: se guarda en la unidad.',
      'Cuando termines los cambios del día, toca el botón verde «Avisar a Bocobay»: se abre WhatsApp con UN solo mensaje con todos los PIN nuevos; eliges el chat de Bocobay y lo envías.',
    ],
  },
  {
    id: 13,
    fecha: '2026-12-01',
    para: 'todos',
    titulo: 'Más informes en PDF',
    puntos: [
      'El reporte mensual de Reservas y los informes de cada unidad (mantenimiento e ingresos) ahora salen como PDF de verdad.',
      'Ya no se abre la ventana de imprimir: en el celular aparece «Compartir / Guardar».',
      'Mientras se arma el PDF, abajo aparece «Preparando el PDF…».',
    ],
  },
  {
    id: 11,
    fecha: '2026-12-01',
    para: 'todos',
    titulo: 'Informes en PDF y ocupación más clara',
    puntos: [
      'El archivo mensual de Tareas, el informe de Registros y el reporte de Bocobay ahora salen como PDF de verdad, con fotos.',
      'En el celular aparece «Compartir / Guardar» para mandarlo por WhatsApp, correo o guardarlo en Archivos.',
      'En Reservas, el cuadro de ocupación ahora son tarjetas: ocupada, llega en pocos días o libre, con el nombre del huésped.',
    ],
  },
  {
    id: 12,
    fecha: '2026-12-01',
    para: 'supervisor',
    titulo: 'Gasto de mantenimiento por unidad',
    puntos: [
      'En la ficha de cada unidad: lo gastado en mantenimiento y repuestos este año y el anterior, más limpieza y servicios.',
      'Toca «Ver últimos» para ver los últimos gastos de esa unidad.',
      'En Unidades → Resumen general hay un ranking de las unidades que más gastan en el año.',
      'Usa los gastos que ya cargas en Reservas → Ingresos.',
    ],
  },
  {
    id: 10,
    fecha: '2026-12-01',
    para: 'todos',
    titulo: 'Diseño nuevo en el resto de la app',
    puntos: [
      'Registros, Reservas, Facturas, Bocobay y Usuarios tienen el mismo estilo que Tareas y Unidades.',
      'Las ventanas para crear o editar tienen campos y botones más grandes.',
      'Con una ventana abierta, el botón ✦ del asistente y el menú de abajo ya no tapan Guardar ni Cancelar.',
      'En Bocobay y Usuarios los botones de agregar ya no quedan debajo del ✦.',
    ],
  },
  {
    id: 9,
    fecha: '2026-12-01',
    para: 'todos',
    titulo: 'Pantalla de Unidades renovada',
    puntos: [
      'Al entrar ves todas las unidades en tarjetas: si está ocupada, quién llega hoy y cuántos pendientes tiene.',
      'Un punto de color lo resume: rojo = urgente, verde = ocupada, beige = libre.',
      'Arriba puedes filtrar: Todas, Con pendientes, Libres o ver el Resumen general.',
      'Toca una unidad para ver su huésped, el PIN y el WiFi, y sus tareas con el botón ✓ para completarlas.',
      'Para volver a la lista, toca «‹ Unidades» arriba a la izquierda.',
    ],
  },
  {
    id: 8,
    fecha: '2026-12-01',
    para: 'todos',
    titulo: 'Pantalla de Tareas renovada',
    puntos: [
      'Las tareas se agrupan en Vencidas, Hoy y Próximos días.',
      'Arriba hay filtros rápidos: Abiertas, Urgentes, Vencidas, En proceso, Completadas y por unidad.',
      'Toca el botón ✓ verde de cada tarea para completarla sin abrirla.',
      'Para borrar una tarea, ábrela: el botón de borrar ahora está adentro (así no se borra por accidente).',
      'Si una unidad recibe huésped hoy, la tarea lo avisa en rojo.',
    ],
  },
  {
    id: 7,
    fecha: '2026-12-01',
    para: 'todos',
    titulo: 'Menú nuevo y un Inicio renovado',
    puntos: [
      'Abajo ahora hay 4 botones: Inicio, Tareas, Unidades y «Más». En «Más» están Registros, Reservas, Facturas, Bocobay, las Novedades, el modo oscuro y cerrar sesión.',
      'El Inicio muestra arriba el resumen del día y lo que está por aprobar.',
      'La app abre más rápido: cada sección se carga cuando entras a ella.',
      'En la computadora, el menú aparece a la izquierda.',
    ],
  },
  {
    id: 6,
    fecha: '2026-11-30',
    para: 'todos',
    titulo: 'Resumen del día y tareas por aprobar',
    puntos: [
      'La primera vez que abres la app cada día aparece el ☀️ Resumen del día. Si lo cierras, en Inicio está el botón para volver a verlo.',
      'El agente ya no crea solo el mantenimiento de A/C: te lo propone en la ventana ❄️ Por aprobar.',
      'Toca ✅ Aceptar para crear la tarea, o ⏸ Posponer y elige hasta cuándo (1 semana, 1 mes, 3 meses o una fecha).',
      'Basta con que uno de los dos (Claudio o Ricardo) responda.',
    ],
  },
  {
    id: 5,
    fecha: '2026-11-24',
    para: 'todos',
    titulo: 'Facturas en PDF, también en iPhone',
    puntos: [
      'El botón "Descargar" de Facturas ahora genera un PDF de verdad (antes era una página web).',
      'En el celular aparece "PDF listo": toca "Compartir / Guardar" para mandarlo por WhatsApp, correo o guardarlo en Archivos.',
      'En la computadora el PDF se descarga directo.',
    ],
  },
  {
    id: 4,
    fecha: '2026-11-20',
    para: 'todos',
    titulo: 'Elige qué facturas descargar',
    puntos: [
      'En Facturas, cada factura tiene ahora una casilla ☐ a la izquierda.',
      'Marca las que necesites y pulsa "⬇ Descargar (2)": baja solo esas, con su propio total.',
      'Si no marcas ninguna, el botón dice "Descargar todas" y funciona como siempre.',
    ],
  },
  {
    id: 3,
    fecha: '2026-11-16',
    para: 'supervisor',
    titulo: 'Agente diario y supervisión',
    puntos: [
      'Cada mañana recibes por Telegram el resumen del día: atrasos, check-ins con pendientes, consumos raros y patrones.',
      'El día 1 de cada mes llega el reporte mensual con el trabajo del mes anterior.',
      'En el historial 🕘 del asistente puedes leer las conversaciones de Ricardo (solo lectura) y borrar las que quieras.',
    ],
  },
  {
    id: 2,
    fecha: '2026-11-16',
    para: 'tecnico',
    titulo: 'Tareas más rápidas',
    puntos: [
      'Pídele al asistente "crea una tarea en PAS 8 para arreglar la ventana" y la crea de una vez, sin preguntar.',
      'Si no ves el recuadro verde ✅ debajo de la respuesta, la tarea NO se guardó.',
      'El agente crea solo las tareas "Mantenimiento A/C (preventivo)" cada 4 meses. Cuando lo hagas, márcala como Completado (no la borres, o se vuelve a crear).',
    ],
  },
  {
    id: 1,
    fecha: '2026-11-16',
    para: 'todos',
    titulo: 'Nuevo asistente con inteligencia artificial ✦',
    puntos: [
      'Toca el botón dorado ✦ (abajo a la derecha) para hablar con el asistente.',
      'Puedes preguntarle por tareas, reservas y consumos, crear o actualizar tareas y pedirle ayuda para diagnosticar fallas.',
      'Toca 🎤 para dictar por voz en vez de escribir.',
      'Toca 🕘 para ver tus conversaciones anteriores.',
    ],
  },
];

// Novedades que le tocan a cada rol
export const novedadesPara = rol => NOVEDADES.filter(n => n.para === 'todos' || n.para === rol);
export const ULTIMA_NOVEDAD = Math.max(0, ...NOVEDADES.map(n => n.id));

// Texto para Telegram (sin usar Claude)
export function textoTelegram(lista, nombre) {
  if (!lista.length) return '';
  const partes = [`🎁 Novedades en la app de Porta al Sole${nombre ? `, ${nombre}` : ''}:`];
  for (const n of [...lista].sort((a, b) => a.id - b.id)) {
    partes.push('', `✨ ${n.titulo}`, ...n.puntos.map(p => `• ${p}`));
  }
  partes.push('', 'Ábrela en portaalsole.vercel.app');
  return partes.join('\n');
}
