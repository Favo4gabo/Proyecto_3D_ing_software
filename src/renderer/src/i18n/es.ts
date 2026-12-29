/**
 * Todos los textos visibles de MOYA (Sprint 1) en español.
 * Sin librería de i18n: un único objeto centralizado facilita revisar y cambiar copys.
 */
export const es = {
  app: {
    name: 'MOYA',
    tagline: 'Visor 3D interactivo',
    sprint: 'Sprint 1 · Núcleo local',
    aria: {
      mainRegion: 'Visor 3D',
      sidebar: 'Panel de controles'
    }
  },

  actions: {
    openModel: 'Abrir modelo',
    changeModel: 'Cambiar modelo',
    closeModel: 'Cerrar modelo',
    resetCamera: 'Centrar vista',
    reassemble: 'Reensamblar',
    reassembleTitle: 'Restaurar todas las piezas a su posición, rotación y escala originales',
    retry: 'Reintentar',
    dismiss: 'Descartar aviso',
    showAll: 'Mostrar todo',
    hideAll: 'Ocultar todo',
    invertNormal: 'Invertir normal',
    pauseCamera: 'Pausar cámara',
    startCamera: 'Activar cámara',
    lockGestures: 'Bloquear gestos',
    unlockGestures: 'Desbloquear gestos',
    lockGesturesTitle: 'Bloquea el efecto de los gestos sin apagar la cámara',
    unlockGesturesTitle: 'Reactiva el control por gestos sobre la escena'
  },

  connectivity: {
    online: 'En línea',
    offline: 'Modo Offline'
  },

  toolbar: {
    openTitle: 'Selecciona un modelo y sus recursos asociados',
    loading: 'Cargando…'
  },

  empty: {
    eyebrow: 'VISOR 3D LOCAL',
    title: 'Tu modelo, bajo control',
    description:
      'Abre un modelo 3D y gestiónalo con capas, despiece, transformaciones por pieza y cortes en tiempo real. Todo el núcleo funciona sin conexión.',
    formatsLabel: 'Formatos compatibles',
    formats: ['GLB', 'GLTF', 'DAE', 'OBJ', 'STL'],
    companionTitle: '¿Tu modelo tiene archivos asociados?',
    companionNote:
      'Selecciona en el mismo diálogo sus texturas, archivos .bin o .mtl. En el diálogo puedes marcar varios archivos a la vez.',
    cta: 'Abrir modelo local',
    privacy: 'Los archivos se procesan localmente. Nada se sube a Internet.'
  },

  loading: {
    title: 'Cargando modelo…',
    subtitle: 'Procesando geometría, capas y materiales'
  },

  errors: {
    eyebrow: 'AVISO DE CARGA',
    title: 'No se pudo cargar el modelo',
    generic: 'Ocurrió un error inesperado al cargar el modelo.',
    noBridge: 'El puente con la aplicación no está disponible. Reinicia MOYA.',
    dialogFailed: 'No se pudo abrir el diálogo de archivos.',
    emptySelection: 'No se seleccionó ningún archivo.'
  },

  sidebar: {
    title: 'Controles',
    subtitle: 'Escena y piezas',
    tabs: {
      layers: 'Capas',
      part: 'Pieza',
      clip: 'Corte'
    },
    footerLeft: 'Corte GPU · Nivel 2A',
    footerRight: '100 % local'
  },

  layers: {
    counter: (visible: number, total: number) => `${visible} de ${total} visibles`,
    emptyTitle: 'Sin capas todavía',
    emptyText: 'Abre un modelo para ver sus piezas y controlar su visibilidad.',
    noModel: 'Abre un modelo para gestionar sus capas.',
    toggleVisibleTitle: (name: string, visible: boolean) =>
      visible ? `Ocultar ${name}` : `Mostrar ${name}`,
    selectTitle: (name: string) => `Seleccionar ${name}`,
    triangleUnit: 'tri',
    opacityShort: 'Opacidad',
    listAria: 'Lista de capas del modelo'
  },

  transform: {
    explodeTitle: 'Despiece',
    explodeDescription: 'Separa las piezas desde el centro del modelo.',
    explodeValue: (percent: number) => `${percent} %`,
    explodeQuick: [
      { label: '0 %', value: 0 },
      { label: '50 %', value: 0.5 },
      { label: '100 %', value: 1 },
      { label: '150 %', value: 1.5 }
    ],
    noSelectionTitle: 'Selecciona una pieza',
    noSelectionText:
      'Haz clic sobre el modelo o elige una capa en la pestaña Capas para editar su posición, rotación, escala, color y opacidad.',
    selectedTitle: 'Pieza seleccionada',
    modeTitle: 'Herramienta del gizmo',
    modes: {
      translate: 'Mover',
      rotate: 'Rotar',
      scale: 'Escalar'
    },
    positionTitle: 'Posición local',
    rotationTitle: 'Rotación',
    scaleTitle: 'Escala',
    axes: {
      x: 'X',
      y: 'Y',
      z: 'Z'
    },
    degrees: '°',
    gestureAxisTitle: 'Eje del arrastre gestual',
    gestureAxisHint:
      'Limita el movimiento por gestos a un eje. «Libre» sigue el plano de la cámara.',
    gestureAxis: {
      free: 'Libre',
      x: 'X',
      y: 'Y',
      z: 'Z'
    },
    appearanceTitle: 'Apariencia',
    colorLabel: 'Color',
    opacityLabel: 'Opacidad',
    visibleLabel: 'Visible',
    visibleOn: 'Sí',
    visibleOff: 'No',
    trianglesLabel: 'Triángulos',
    noModel: 'Abre un modelo para ajustar el despiece y las piezas.'
  },

  clip: {
    title: 'Corte libre',
    level: 'NIVEL 2A',
    enableTitle: 'Activar corte',
    description:
      'Doble plano sincronizado en tiempo real. Cada mitad conserva un semiespacio y se separa a lo largo de la normal.',
    noModel: 'Abre un modelo para activar el corte libre.',
    enabledLabel: 'Activado',
    disabledLabel: 'Desactivado',
    normalTitle: 'Normal del plano',
    axisPresets: {
      x: 'Eje X',
      y: 'Eje Y',
      z: 'Eje Z'
    },
    azimuthLabel: 'Azimut',
    elevationLabel: 'Elevación',
    offsetTitle: 'Posición del plano',
    offsetValue: (value: number) => value.toFixed(2),
    gapTitle: 'Separación entre mitades',
    gapValue: (value: number) => value.toFixed(2),
    halvesTitle: 'Mitades visibles',
    halfA: 'Mitad A',
    halfASub: 'Lado +normal',
    halfB: 'Mitad B',
    halfBSub: 'Lado −normal',
    gestureCutTitle: 'Corte gestual (✌️)',
    gestureCutHint: '1 mano inclina el plano · 2 puños separan mitades',
    note: 'El corte se calcula en la GPU sobre las dos mitades; no modifica la geometría original.',
    disabledHint: 'Activa el corte para previsualizar las mitades y ajustar los planos.'
  },

  gestures: {
    legendTitle: 'Gestos',
    pinch: 'Pinza',
    pinchDesc: 'Toca una pieza y arrástrala',
    pinchPartDesc: (tool: string) => `Apunta a una pieza (${tool}) o vacía para orbitar`,
    pinchModelDesc: 'Orbita la cámara sin desarmar el modelo',
    fist: '1 Puño',
    fistDesc: 'Agarra una pieza o orbita en vacío',
    fistPartDesc: 'Agarra una pieza o orbita en vacío',
    fistModelDesc: 'Orbita la cámara 360° sin desarmar piezas',
    twoFistsEmpty: '2 Puños (vacío)',
    twoFistsEmptyDesc: 'Separar = acercar · juntar = alejar',
    twoFistsDual: '2 Puños (2 piezas)',
    twoFistsDualDesc: 'Mueve ambas capas a la vez',
    twoFistsSame: '2 Puños (misma)',
    twoFistsSameDesc: 'Mueve, rota y escala automáticamente',
    peaceCut: '✌️ 0.5 s',
    peaceCutDesc: 'Activa/sale de Corte (1 mano plano · 2 puños separan)',
    palm: 'Palma abierta',
    palmDesc: 'Desliza ↑ ↓ ajusta despiece',
    twoHands: 'Dos pinzas',
    twoHandsDesc: 'Acerca o aleja la vista',
    labels: {
      pinch_start: 'Pinza',
      pinch_move: 'Pinza',
      pinch_end: 'Pinza',
      grab_start: 'Puño',
      grab_move: 'Puño',
      grab_end: 'Puño',
      two_hand_scale_start: 'Zoom 2 manos',
      two_hand_scale_move: 'Zoom 2 manos',
      two_hand_scale_end: 'Zoom 2 manos',
      swipe_left: 'Swipe ←',
      swipe_right: 'Swipe →',
      swipe_up: 'Swipe ↑',
      swipe_down: 'Swipe ↓',
      peace_hold: 'Corte gestual ✌️',
      blade_move: 'Plano de corte'
    },
    none: 'Sin gestos todavía'
  },

  monitor: {
    title: 'Biometría',
    cameraReadyTitle: 'Seguimiento de manos',
    cameraAlt: 'Vista previa de la cámara para control gestual',
    stats: {
      fps: 'FPS',
      ram: 'RAM',
      cpu: 'CPU',
      hands: 'Manos'
    },
    lastGesture: 'Último gesto',
    phases: {
      idle: 'Cámara en espera',
      'requesting-camera': 'Solicitando cámara…',
      'loading-model': 'Cargando modelo de manos…',
      ready: 'Seguimiento activo',
      stopped: 'Cámara pausada',
      error: 'Cámara no disponible'
    },
    errors: {
      permission: 'Permiso de cámara denegado. Habilítalo en Ajustes de Windows → Privacidad → Cámara.',
      'no-camera': 'No se encontró una cámara disponible en este equipo.',
      'camera-busy': 'La cámara está siendo usada por otra aplicación.',
      model: 'No se pudo cargar el modelo de manos local (MediaPipe).',
      unknown: 'No se pudo iniciar la cámara. Puedes seguir usando el ratón.'
    },
    delegate: {
      GPU: 'GPU',
      CPU: 'CPU'
    },
    delegateToggleTitle: (next: 'GPU' | 'CPU') =>
      `Cambiar inferencia de manos en el worker a ${next}`,
    gestureTargetLabel: 'Modo gestual',
    gestureTargets: {
      part: 'Pieza',
      model: 'Modelo'
    },
    gestureTargetTitles: {
      part: 'Manipula piezas individuales (Mover, Rotar o Escalar según la herramienta activa)',
      model: 'Inspecciona el modelo completo (orbitar y zoom) sin mover piezas sueltas'
    },
    gesturesLockedBadge: 'Gestos bloqueados',
    cameraSelectLabel: 'Seleccionar cámara',
    cameraDefault: 'Cámara predeterminada',
    cameraFallback: (index: number) => `Cámara ${index}`,
    offlineHint: 'Sin cámara: el visor y el ratón siguen funcionando.'
  },

  modelInfo: {
    parts: 'piezas',
    triangles: 'triángulos',
    format: 'Formato'
  },

  viewport: {
    legendTitle: 'Gestos',
    quickHelp: 'Arrastra para orbitar · Rueda para acercar · Clic en una pieza para seleccionar',
    cameraResetDone: 'Vista centrada',
    clipActive: 'Corte 2A activo',
    gestureCutActive: 'Corte gestual activo',
    exitGestureCut: 'Salir del corte gestual',
    explodeActive: (percent: number) => `Despiece ${percent} %`,
    reticleOrbit: 'Orbitar',
    reticleModelMode: 'Modelo completo',
    reticleScale: 'Zoom 2 manos',
    reticleBimanual: 'Bimanual',
    reticleCutPlane: 'Corte activo',
    reticleCutGap: 'Separar mitades',
    gesturesLockedStatus: 'Gestos bloqueados',
    gestureModePart: 'Modo Pieza · Bimanual',
    gestureModeModel: 'Modelo completo'
  }
} as const

export type Copy = typeof es
