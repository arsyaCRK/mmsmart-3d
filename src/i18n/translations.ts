import type { Lang, TranslationSchema } from '../types/domain';

const RU: TranslationSchema = {
  meta: {
    title: 'MiMiSmart — Проводной умный дом инженерного класса',
    description:
      'Интерактивный 3D-шоурум MiMiSmart (ООО «СмартБрик»): проводная шина CAN/i3, контроллер CM9, защита от протечек WLS4, панель MiMiPanel и онлайн-калькулятор сметы.',
  },
  a11y: {
    skipToContent: 'Перейти к содержанию',
    mainNavLabel: 'Основная навигация MiMiSmart',
    chapterNavLabel: 'Навигация по актам 3D-шоурума',
    scenarioGroupLabel: 'Переключение глобального сценария дома',
    languageSwitchLabel: 'Выбор языка интерфейса',
  },
  header: {
    sinceBadge: 'с 2004',
    inspectEnter: 'Осмотреть 3D',
    inspectExit: 'Выйти из осмотра (Esc)',
    inspectHint: 'Перетаскивайте для вращения · Колёсико или щипок для масштаба',
    ctaCalculate: 'Рассчитать',
  },
  scenarios: {
    morning: {
      label: 'Утро',
      shortStatus: '4200K · шторы 95% · приток',
    },
    evening: {
      label: 'Вечер',
      shortStatus: '2750K · биокамин · комфорт',
    },
    cinema: {
      label: 'Кино',
      shortStatus: 'блэкаут · 2600K · 5.1 аудио',
    },
    night: {
      label: 'Ночь',
      shortStatus: '2400K · дорожка · тихий режим',
    },
    leak: {
      label: 'Протечка',
      shortStatus: 'WLS4 · кран перекрыт <10 мс',
    },
  },
  actsNav: {
    1: 'Пролог · Вилла',
    2: 'Живые сценарии',
    3: 'DIN-щит и CM9',
    4: 'MiMiPanel',
    5: 'X-Ray · WLS4 · Кейсы',
    6: '3D-Конфигуратор',
  },
  act1: {
    eyebrow: 'MIMISMART · С 2004 ГОДА · 8 ПОКОЛЕНИЙ',
    heading: 'Проводной умный дом инженерного класса',
    subtitle:
      'Свет, климат, шторы, мультирум и защита от протечек на единой автономной шине CAN/i3 — без облака и задержек.',
    metrics: [
      { value: '>5 000', label: 'проектов' },
      { value: '>50', label: 'партнёров' },
      { value: '<10 мс', label: 'отклик шины' },
    ],
    ctaPrimary: 'Рассчитать проект',
    ctaLeakDemo: 'Сценарий: Протечка',
    scrollPrompt: 'Листайте вниз, чтобы войти внутрь дома и DIN-щита',
  },
  act2: {
    eyebrow: '02 · ЖИВЫЕ СЦЕНАРИИ ИНТЕРЬЕРА',
    heading: 'Синхронная работа пяти подсистем',
    description:
      'Одно касание перестраивает весь интерьер: трековый свет DALI-2, шторы во всю высоту второго света, невидимый климат и мультирум.',
    layers: {
      lighting: 'Свет DALI-2',
      curtains: 'Электрошторы',
      climate: 'Невидимый климат',
      multiroom: 'Мультирум',
    },
    dimmerLabel: 'Яркость света',
    telemetryCct: 'Спектр',
    telemetryCurtains: 'Шторы',
    telemetryClimate: 'Климат',
  },
  act3: {
    eyebrow: '03 · ЩИТ DIN И ШИНА CAN / i3',
    heading: 'Децентрализованная проводная надёжность',
    description:
      'Все модули MiMiSmart собираются и тестируются на производстве в России. Децентрализованная шина CAN/i3 продолжает работать даже при отключении интернета.',
    explodeOpen: 'Разобрать CM9',
    explodeClose: 'Собрать CM9',
    dinUnitSuffix: 'DIN',
    factLine:
      'ARM Cortex-M3 · 24 В витая пара · Локальная логика без облака · 5 лет гарантии на оборудование + бессрочная поддержка ПО',
  },
  act4: {
    eyebrow: '04 · ТАКТИЛЬНЫЙ КОНТРОЛЬ',
    heading: 'MiMiPanel, выключатели и приложение',
    interactiveHint:
      'Нажмите прямо на 3D-экран MiMiPanel слева, чтобы переключить сценарий дома или изменить яркость.',
    bullets: [
      'Локальный отклик <10 мс без облачных серверов',
      'Совместимость с любыми дизайнерскими рамками и выключателями',
      'Скрытые мини-датчики температуры, влажности и CO₂ без коробок на стенах',
      'Поддержка Алисы, Siri, Маруси и Apple Home / Matter',
    ],
    panelBusStatus: 'CAN OK · LOCAL',
    panelLeakBanner: 'ТРЕВОГА WLS4 · Кран перекрыт',
  },
  act5: {
    eyebrow: '05 · X-RAY ЭКОСИСТЕМЫ · WLS4 · КЕЙСЫ',
    heading: 'Автономная защита и проверенные объекты',
    tabs: {
      leak: 'Защита WLS4',
      cases: 'Кейсы',
      b2b: 'Дизайнерам и B2B',
    },
    leakDescription:
      'Миниатюрный датчик WLS4 (Ø20 мм) монтируется заподлицо в плитку, защищён от влажной уборки и перекрывает моторизованный шаровой кран напрямую по шине CAN/i3 от резервного ИБП 24 В.',
    leakTriggerStart: 'Запустить тест протечки',
    leakTriggerReset: 'Сбросить тревогу (Вечер)',
    localBadge: 'Локально · без интернета · <10 мс',
    valveClosed: 'КРАН ПЕРЕКРЫТ · 90°',
    valveOpen: 'КРАН ОТКРЫТ · НОРМА',
    b2bTitle: 'Интерьерная свобода и инженерия под ключ',
    b2bDescription:
      'Скрытые датчики размером с фундук избавляют стены от лишних термостатов. MiMiSmart берёт на себя проектирование, заводскую сборку DIN-щита и ПНР.',
    b2bBullets: [
      'Полный комплект рабочей документации для электриков и строителей',
      'Заводская сборка и стендовая проверка щита до доставки на объект',
      'Партнёрская программа и техподдержка для архитекторов и интеграторов',
    ],
    b2bContactLabel: 'Партнёрский отдел: b2b@mmsmart.ru',
  },
  act6: {
    eyebrow: '06 · 3D-КОНФИГУРАТОР ПРОЕКТА',
    heading: 'Соберите систему и получите смету',
    propertyLabel: 'Тип объекта',
    propertyTypes: {
      apartment: 'Квартира',
      penthouse: 'Пентхаус',
      house: 'Коттедж',
    },
    areaLabel: 'Площадь объекта',
    areaUnit: 'м²',
    subsystemsLabel: 'Подсистемы автоматизации',
    subsystems: {
      lighting: 'Освещение DALI-2',
      climate: 'Климат и CO₂',
      curtains: 'Электрошторы',
      security: 'Протечки WLS4 и охрана',
      multiroom: 'Мультирум',
      panel: 'Панели MiMiPanel',
    },
    minOneHint: 'Минимум 1 подсистема должна быть активна',
    estimateLabel: 'Ориентировочная стоимость',
    estimateFootnote: 'Включает проект, сборку щита на заводе и ПНР · от 150 000 ₽',
    rangePrefix: 'Диапазон ±10%:',
    bomTitle: 'Расчётный состав DIN-щита',
    cabinetLabel: 'Рекомендуемый щит',
    dinSuffix: 'DIN',
    formTitle: 'Обсудить проект с инженером',
    formNameLabel: 'Ваше имя',
    formNamePlaceholder: 'Алексей',
    formContactLabel: 'Телефон или Telegram',
    formContactPlaceholder: '+7 (903) 968-59-11 или @username',
    formCommentLabel: 'Комментарий или ЖК (необязательно)',
    formCommentPlaceholder: 'ЖК, стадия ремонта, пожелания по шоуруму',
    formSubmit: 'Получить инженерный расчёт',
    formErrors: {
      nameRequired: 'Укажите ваше имя',
      nameTooShort: 'Имя должно содержать минимум 2 символа',
      contactRequired: 'Укажите телефон или @telegram',
      contactInvalid: 'Введите корректный номер телефона или @telegram',
    },
    confirmationTitle: 'Заявка сформирована',
    confirmationBadge: 'Демо-расчёт сохранён',
    confirmationNote:
      'Инженер MiMiSmart свяжется с вами в рабочее время. Срочный вопрос: +7 (903) 968-59-11, 8 (800) 505-20-53 или call@mmsmart.ru.',
    copyId: 'Скопировать номер',
    copiedId: 'Номер скопирован',
    newEstimate: 'Новый расчёт',
  },
  fallback: {
    loadingTitle: 'Загрузка 3D-шоурума MiMiSmart',
    loadingSubtitle: 'Инициализация архитектурной сцены и DIN-щита…',
    noWebglBadge: '2D архитектурный режим · WebGL недоступен',
    villaLabel: 'Архитектурная вилла · CAN/i3',
    dinLabel: 'Щит DIN · CM9 / RHX8-S2',
    wls4Label: 'Датчик WLS4',
  },
  footer: {
    companyLine:
      'MiMiSmart (ООО «СмартБрик») — российская разработка и производство проводных систем умного дома с 2004 года.',
    warrantyLine: '5 лет гарантии на оборудование + бессрочная поддержка ПО',
    showroomHeading: 'Шоурум и офис в Москве',
    address:
      'г. Москва, Новоданиловская наб., д. 6, корп. 1, БЦ «Данилов Плаза», 9 эт., оф. 906',
    hours: 'пн–пт 09:00–18:00',
    suitcaseNote: 'Возможен выезд инженера с рабочим демо-чемоданом на ваш объект.',
    contactsHeading: 'Контакты',
    copyright: '© 2004–2026 MiMiSmart (ООО «СмартБрик»)',
  },
};

const EN: TranslationSchema = {
  meta: {
    title: 'MiMiSmart — Engineering-Grade Wired Smart Home',
    description:
      'Interactive 3D showroom by MiMiSmart (SmartBrick LLC): wired CAN/i3 bus, CM9 controller, WLS4 leak shutoff, MiMiPanel wall display, and live DIN cabinet configurator.',
  },
  a11y: {
    skipToContent: 'Skip to main content',
    mainNavLabel: 'MiMiSmart main navigation',
    chapterNavLabel: '3D showroom chapter navigation',
    scenarioGroupLabel: 'Global home scenario switcher',
    languageSwitchLabel: 'Interface language switch',
  },
  header: {
    sinceBadge: 'Est. 2004',
    inspectEnter: 'Inspect 3D',
    inspectExit: 'Exit Inspect (Esc)',
    inspectHint: 'Drag to orbit · Scroll wheel or pinch to zoom',
    ctaCalculate: 'Estimate',
  },
  scenarios: {
    morning: {
      label: 'Morning',
      shortStatus: '4200K · 95% open · fresh air',
    },
    evening: {
      label: 'Evening',
      shortStatus: '2750K · fireplace · comfort',
    },
    cinema: {
      label: 'Cinema',
      shortStatus: 'blackout · 2600K · 5.1 audio',
    },
    night: {
      label: 'Night',
      shortStatus: '2400K · step path · quiet',
    },
    leak: {
      label: 'Leak Alert',
      shortStatus: 'WLS4 · valve closed <10 ms',
    },
  },
  actsNav: {
    1: 'Prologue · Villa',
    2: 'Living Scenes',
    3: 'DIN Panel & CM9',
    4: 'MiMiPanel',
    5: 'X-Ray · WLS4 · Cases',
    6: '3D Configurator',
  },
  act1: {
    eyebrow: 'MIMISMART · SINCE 2004 · 8 GENERATIONS',
    heading: 'Engineering-grade wired smart home',
    subtitle:
      'Lighting, climate, curtains, multi-room audio, and leak protection unified on an autonomous CAN/i3 bus — zero cloud, zero lag.',
    metrics: [
      { value: '>5,000', label: 'projects' },
      { value: '>50', label: 'partners' },
      { value: '<10 ms', label: 'bus latency' },
    ],
    ctaPrimary: 'Estimate Project',
    ctaLeakDemo: 'Scenario: Leak Alert',
    scrollPrompt: 'Scroll down to fly inside the residence and DIN cabinet',
  },
  act2: {
    eyebrow: '02 · LIVING ROOM SCENARIOS',
    heading: 'Five subsystems moving in unison',
    description:
      'A single scene transforms the entire space: DALI-2 architectural tracks, full-height motorized drapery, invisible climate, and multi-room audio.',
    layers: {
      lighting: 'DALI-2 Lighting',
      curtains: 'Motorized Curtains',
      climate: 'Invisible Climate',
      multiroom: 'Multi-Room',
    },
    dimmerLabel: 'Lighting brightness',
    telemetryCct: 'CCT',
    telemetryCurtains: 'Curtains',
    telemetryClimate: 'Climate',
  },
  act3: {
    eyebrow: '03 · DIN CABINET & CAN / i3 BUS',
    heading: 'Decentralized wired reliability',
    description:
      'Every MiMiSmart module is engineered, assembled, and bench-tested in-house. The decentralized CAN/i3 backbone runs seamlessly even without internet.',
    explodeOpen: 'Explode CM9',
    explodeClose: 'Assemble CM9',
    dinUnitSuffix: 'DIN',
    factLine:
      'ARM Cortex-M3 · 24V twisted pair · Cloud-free local logic · 5-year hardware warranty + lifetime software support',
  },
  act4: {
    eyebrow: '04 · TACTILE CONTROL',
    heading: 'MiMiPanel, designer switches & app',
    interactiveHint:
      'Click directly on the 3D MiMiPanel display on the left to switch the home scenario or adjust brightness.',
    bullets: [
      'Sub-10 ms local response with zero cloud round-trips',
      'Works with any architectural switch frames and designer keypads',
      'Concealed micro-sensors for temperature, humidity, and CO₂ — zero wall clutter',
      'Voice & ecosystem ready: Alice, Siri, Marusya, and Apple Home / Matter',
    ],
    panelBusStatus: 'CAN OK · LOCAL',
    panelLeakBanner: 'WLS4 LEAK ALERT · Valve closed',
  },
  act5: {
    eyebrow: '05 · ECOSYSTEM X-RAY · WLS4 · CASES',
    heading: 'Autonomous protection & proven projects',
    tabs: {
      leak: 'WLS4 Protection',
      cases: 'Projects',
      b2b: 'Designers & B2B',
    },
    leakDescription:
      'The flush-mounted Ø20 mm WLS4 tile sensor ignores wet mopping and closes the motorized ball valve directly over CAN/i3 on 24V UPS backup.',
    leakTriggerStart: 'Run Leak Test',
    leakTriggerReset: 'Reset Alarm (Evening)',
    localBadge: 'Local · offline-safe · <10 ms',
    valveClosed: 'VALVE CLOSED · 90°',
    valveOpen: 'VALVE OPEN · NORMAL',
    b2bTitle: 'Interior freedom & turnkey engineering',
    b2bDescription:
      'Hazelnut-sized hidden sensors remove bulky wall thermostats. MiMiSmart delivers electrical blueprints, factory-wired DIN cabinets, and commissioning.',
    b2bBullets: [
      'Complete electrical schematics for site contractors and lighting designers',
      'Factory-assembled and pre-tested DIN cabinet ready for rapid installation',
      'Dedicated partner program and engineering support for architects & integrators',
    ],
    b2bContactLabel: 'Partner desk: b2b@mmsmart.ru',
  },
  act6: {
    eyebrow: '06 · 3D PROJECT CONFIGURATOR',
    heading: 'Configure your system & get a live estimate',
    propertyLabel: 'Property type',
    propertyTypes: {
      apartment: 'Apartment',
      penthouse: 'Penthouse',
      house: 'House',
    },
    areaLabel: 'Floor area',
    areaUnit: 'm²',
    subsystemsLabel: 'Automation subsystems',
    subsystems: {
      lighting: 'DALI-2 Lighting',
      climate: 'Climate & CO₂',
      curtains: 'Motorized Curtains',
      security: 'WLS4 Leak & Security',
      multiroom: 'Multi-Room Audio',
      panel: 'MiMiPanel Displays',
    },
    minOneHint: 'At least 1 subsystem must remain active',
    estimateLabel: 'Estimated turnkey budget',
    estimateFootnote: 'Includes engineering, factory cabinet assembly & commissioning · from 150,000 ₽',
    rangePrefix: '±10% range:',
    bomTitle: 'Estimated DIN Cabinet BOM',
    cabinetLabel: 'Recommended enclosure',
    dinSuffix: 'DIN',
    formTitle: 'Discuss project with an engineer',
    formNameLabel: 'Your name',
    formNamePlaceholder: 'Alexey',
    formContactLabel: 'Phone or Telegram',
    formContactPlaceholder: '+7 (903) 968-59-11 or @username',
    formCommentLabel: 'Notes or residence (optional)',
    formCommentPlaceholder: 'Residence name, renovation stage, showroom visit',
    formSubmit: 'Request Engineering Quote',
    formErrors: {
      nameRequired: 'Please enter your name',
      nameTooShort: 'Name must be at least 2 characters',
      contactRequired: 'Please enter a phone number or @telegram',
      contactInvalid: 'Enter a valid phone number or @telegram handle',
    },
    confirmationTitle: 'Request Created',
    confirmationBadge: 'Demo quote recorded',
    confirmationNote:
      'A MiMiSmart engineer will follow up during business hours. Direct line: +7 (903) 968-59-11, 8 (800) 505-20-53, or call@mmsmart.ru.',
    copyId: 'Copy request ID',
    copiedId: 'Request ID copied',
    newEstimate: 'New estimate',
  },
  fallback: {
    loadingTitle: 'Loading MiMiSmart 3D Showroom',
    loadingSubtitle: 'Preparing architectural scene and DIN cabinet…',
    noWebglBadge: '2D Architectural Mode · WebGL unavailable',
    villaLabel: 'Architectural Villa · CAN/i3',
    dinLabel: 'DIN Cabinet · CM9 / RHX8-S2',
    wls4Label: 'WLS4 Sensor',
  },
  footer: {
    companyLine:
      'MiMiSmart (SmartBrick LLC) — Russian engineering and manufacturing of wired smart home systems since 2004.',
    warrantyLine: '5-year hardware warranty + lifetime software support',
    showroomHeading: 'Moscow Showroom & Office',
    address:
      'Moscow, Novodanilovskaya Emb., 6 bldg. 1, Danilov Plaza BC, 9th floor, office 906',
    hours: 'Mon–Fri 09:00–18:00',
    suitcaseNote: 'On-site engineer visits with a live demo suitcase are available.',
    contactsHeading: 'Contacts',
    copyright: '© 2004–2026 MiMiSmart (SmartBrick LLC)',
  },
};

export const TRANSLATIONS: Record<Lang, TranslationSchema> = {
  ru: RU,
  en: EN,
};
