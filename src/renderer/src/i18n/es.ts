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
    retry: 'Reintentar',
    dismiss: 'Descartar aviso',
    showAll: 'Mostrar todo',
    hideAll: 'Ocultar todo',
    invertNormal: 'Invertir normal',
    pauseCamera: 'Pausar cámara',
    startCamera: 'Activar cámara'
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
    note: 'El corte se calcula en la GPU sobre las dos mitades; no modifica la geometría original.',
    disabledHint: 'Activa el corte para previsualizar las mitades y ajustar los planos.'
  },

  gestures: {
    legendTitle: 'Gestos',
    pinch: 'Pinza',
    pinchDesc: 'Toca una pieza y arrástrala',
    fist: 'Puño',
    fistDesc: 'Desplaza la pieza seleccionada',
    palm: 'Palma abierta',
    palmDesc: 'Desliza: ← → cambia de pieza · ↑ ↓ ajusta despiece',
    twoHands: 'Dos pinzas',
    twoHandsDesc: 'Acerca o aleja la vista',
    labels: {
      pinch_start: 'Pinza',
      pinch_move: 'Pinza',
      pinch_end: 'Pinza',
      grab_start: 'Puño',
      grab_move: 'Puño',
      grab_end: 'Puño',
      two_hand_scale_start: 'Escala a dos manos',
      two_hand_scale_move: 'Escala a dos manos',
      two_hand_scale_end: 'Escala a dos manos',
      point_start: 'Apuntar',
      point_move: 'Apuntar',
      point_end: 'Apuntar',
      cut_edge_start: 'Canto de corte',
      cut_edge_move: 'Canto de corte',
      cut_edge_end: 'Canto de corte',
      reset_hold: 'Restablecer',
      swipe_left: 'Swipe ←',
      swipe_right: 'Swipe →',
      swipe_up: 'Swipe ↑',
      swipe_down: 'Swipe ↓'
    },
    none: 'Sin gestos todavía'
  },

  tutorial: {
    button: 'Ayuda / Gestos',
    title: 'Guía de gestos',
    subtitle: 'Instrucciones opcionales · cámara y procesamiento locales',
    close: 'Cerrar ayuda',
    continue: 'Seguir en el visor',
    previous: 'Gesto anterior',
    next: 'Gesto siguiente',
    loadDemo: 'Cargar demo libre',
    practice: 'Probar en el visor con modelo demo',
    skip: 'Omitir guía',
    exitDemo: 'Salir de la demo',
    currentStep: 'Paso de práctica',
    gestureLabel: 'Gesto',
    completed: 'Gesto completado',
    waiting: 'Mantén la pose y completa el movimiento',
    cameraRequired: 'Activa la cámara para validar este gesto',
    replacingModel: 'La práctica cerrará el modelo actual. Sus cambios no se guardan.',
    cancelReplace: 'Conservar mi modelo',
    confirmReplace: 'Continuar con la demo',
    modelError: 'No se pudo cargar la demo local de gestos.',
    videoLabel: 'Demostración visual del gesto',
    fallbackLabel: 'Ilustración de referencia del gesto',
    silhouette: {
      guia: 'Guía',
      esqueleto: 'Esqueleto',
      ocultar: 'Ocultar'
    },
    steps: {
      apuntar: {
        title: 'Apuntar y seleccionar',
        description: 'Extiende el índice y apunta a una pieza durante un instante para seleccionarla por raycast.',
        instruction: 'Índice extendido · otros dedos relajados',
        media: 'point.mp4'
      },
      pinza: {
        title: 'Pinza: mover X / Y / Z',
        description: 'Haz pinza sobre una pieza y arrastra. El eje se limita desde el control de gesto en la pestaña Pieza.',
        instruction: 'Pulgar + índice · arrastra con suavidad',
        media: 'pinch-move.mp4'
      },
      rotar: {
        title: 'Rotar una pieza',
        description: 'Selecciona Rotar en la pestaña Pieza y usa la pinza para girar la pieza seleccionada.',
        instruction: 'Modo Rotar · pinza sostenida · movimiento',
        media: 'rotate.mp4'
      },
      despiece: {
        title: 'Despiece / explosión',
        description: 'Con la palma abierta, desliza arriba para aumentar el despiece o abajo para reducirlo.',
        instruction: 'Palma abierta · swipe vertical',
        media: 'explode.mp4'
      },
      corte: {
        title: 'Mover el plano de corte',
        description: 'Desliza el canto de la mano horizontalmente; MOYA activa el corte GPU y desplaza el plano.',
        instruction: 'Dedos juntos de canto · desliza horizontalmente',
        media: 'cut-edge.mp4'
      },
      restablecer: {
        title: 'Restablecer vista',
        description: 'Mantén la palma abierta y quieta para centrar la cámara y limpiar despiece y corte.',
        instruction: 'Palma abierta · mantenla quieta 1,4 s',
        media: 'reset.mp4'
      }
    }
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
    minimize: 'Minimizar monitor (no pausa la cámara)',
    hide: 'Ocultar monitor (los gestos siguen activos)',
    show: 'Mostrar biometría',
    restore: 'Restaurar monitor',
    cameraRunning: 'Cámara activa',
    cameraPaused: 'Cámara pausada',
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
    explodeActive: (percent: number) => `Despiece ${percent} %`
  }
} as const

export type Copy = typeof es
