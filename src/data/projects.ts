import type { ProjectCase } from '../types/domain';

export const PROJECTS: readonly ProjectCase[] = [
  {
    id: 'festivalny',
    title: {
      ru: 'ЖК «Фестивальный»',
      en: 'Festivalny Residence',
    },
    areaLabel: {
      ru: '190 м²',
      en: '190 m²',
    },
    category: {
      ru: 'Квартира бизнес-класса',
      en: 'Business-class apartment',
    },
    summary: {
      ru: 'Активные фанкойлы с контролем CO₂, трековое освещение DALI-2, электрокарнизы и автономная защита от протечек WLS4.',
      en: 'Active fan-coils with CO₂ control, DALI-2 architectural lighting, motorized drapery, and autonomous WLS4 leak shutoff.',
    },
    tags: {
      ru: ['DALI-2', 'Фанкойлы', 'Электрошторы', 'WLS4'],
      en: ['DALI-2', 'Fan-coils', 'Motorized curtains', 'WLS4'],
    },
  },
  {
    id: 'riverdale',
    title: {
      ru: 'Riverdale Apartments',
      en: 'Riverdale Apartments',
    },
    areaLabel: {
      ru: '84 м²',
      en: '84 m²',
    },
    category: {
      ru: 'Апартаменты',
      en: 'City apartments',
    },
    summary: {
      ru: 'Сценарное освещение с диммированием, покомнатный микроклимат без термостатов на стенах и мультирум-аудио.',
      en: 'Scene-based dimmable lighting, concealed room-by-room climate with zero wall thermostats, and multi-room audio.',
    },
    tags: {
      ru: ['Сценарный свет', 'Климат', 'Мультирум'],
      en: ['Scene lighting', 'Climate', 'Multi-room'],
    },
  },
  {
    id: 'oko-towers',
    title: {
      ru: 'Москва-Сити, «ОКО Towers»',
      en: 'Moscow City, OKO Towers',
    },
    areaLabel: {
      ru: 'Панорамные апартаменты',
      en: 'Panoramic residence',
    },
    category: {
      ru: 'Высотные апартаменты',
      en: 'High-rise residence',
    },
    summary: {
      ru: 'Синхронизация панорамных блэкаут-карнизов по солнцу, тихий микроклимат и круглосуточный мониторинг безопасности.',
      en: 'Sun-tracked panoramic blackout curtains, quiet microclimate orchestration, and 24/7 security monitoring.',
    },
    tags: {
      ru: ['Панорамные карнизы', 'Микроклимат', 'Безопасность'],
      en: ['Panoramic curtains', 'Microclimate', 'Security'],
    },
  },
  {
    id: 'renaissance-park',
    title: {
      ru: 'КП «Ренессанс Парк»',
      en: 'Renaissance Park Estate',
    },
    areaLabel: {
      ru: 'Загородная резиденция',
      en: 'Country residence',
    },
    category: {
      ru: 'Коттедж',
      en: 'Private house',
    },
    summary: {
      ru: 'Единая шина CAN/i3 на дом и участок: автоматизация котельной, ландшафтный свет, резервное питание ИБП и охрана.',
      en: 'Unified CAN/i3 backbone for house and grounds: boiler automation, landscape lighting, UPS backup, and perimeter security.',
    },
    tags: {
      ru: ['Котельная', 'Ландшафт', 'ИБП', 'Охрана'],
      en: ['Boiler room', 'Landscape', 'UPS', 'Security'],
    },
  },
  {
    id: 'park-avenue',
    title: {
      ru: 'КП «Park Avenue»',
      en: 'Park Avenue Estate',
    },
    areaLabel: {
      ru: 'Загородная резиденция',
      en: 'Country residence',
    },
    category: {
      ru: 'Коттедж',
      en: 'Private house',
    },
    summary: {
      ru: 'Комплексная инженерия дома: каскадный климат, фасадная подсветка, контроль протечек всех стояков и панели MiMiPanel.',
      en: 'Full estate engineering: cascaded HVAC, architectural facade lighting, multi-riser leak protection, and MiMiPanel control.',
    },
    tags: {
      ru: ['Котельная', 'Ландшафт', 'WLS4', 'MiMiPanel'],
      en: ['Boiler room', 'Landscape', 'WLS4', 'MiMiPanel'],
    },
  },
] as const;
