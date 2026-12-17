import type { HardwareSpec } from '../types/domain';

export const HARDWARE_MODULES: readonly HardwareSpec[] = [
  {
    id: 'cm9',
    model: 'CM9 / CUARM5M',
    dinUnits: 4,
    rail: 'top',
    title: {
      ru: 'Центральный контроллер шины CAN/i3',
      en: 'Central CAN/i3 Bus Controller',
    },
    summary: {
      ru: 'Флагманский контроллер на базе ARM Cortex-M3. Хранит всю логику сценариев локально, работает автономно без облака и интернета.',
      en: 'Flagship ARM Cortex-M3 controller. Executes all automation logic locally with zero cloud dependency and sub-10 ms latency.',
    },
    channels: 'ARM Cortex-M3 · CAN/i3 · ETH · USB',
    ledHint: {
      ru: 'PWR зелёный · TX/RX обмен по шине · ALARM при протечке WLS4',
      en: 'PWR green · TX/RX bus traffic · ALARM flash on WLS4 leak',
    },
  },
  {
    id: 'gw5x2',
    model: 'GW5X2',
    dinUnits: 2,
    rail: 'top',
    title: {
      ru: 'Многоканальный шлюз и разветвитель шины',
      en: 'Multi-Branch CAN/i3 Bus Gateway',
    },
    summary: {
      ru: 'Объединяет ветви звёздной топологии CAN/i3, гальванически изолирует линии и обеспечивает стабильную доставку пакетов.',
      en: 'Connects star-topology CAN/i3 branches with galvanic isolation for deterministic packet delivery across floors.',
    },
    channels: '5×2 CAN/i3 · 24V DC · 100BASE-TX',
    ledHint: {
      ru: 'Индикация активности каждой ветви и целостности линии',
      en: 'Per-branch activity and bus integrity indicators',
    },
  },
  {
    id: 'dali2',
    model: 'DALI-2',
    dinUnits: 2,
    rail: 'top',
    title: {
      ru: 'Шлюз архитектурного освещения DALI-2',
      en: 'DALI-2 Architectural Lighting Gateway',
    },
    summary: {
      ru: 'Плавное 16-битное диммирование, управление цветовой температурой Tunable White (2400K–5000K) и адресация до 64 светильников.',
      en: 'Smooth 16-bit dimming, Tunable White CCT control (2400K–5000K), and individual addressing for up to 64 luminaires.',
    },
    channels: 'DALI-2 · 64 ECG · 16 GR · DT8 CCT',
    ledHint: {
      ru: 'DALI BUS OK · активная синхронизация треков и карнизной подсветки',
      en: 'DALI BUS OK · live track and cove luminaire synchronization',
    },
  },
  {
    id: 'rs485',
    model: 'RS485',
    dinUnits: 2,
    rail: 'top',
    title: {
      ru: 'Интерфейсный модуль Modbus / RS-485',
      en: 'Modbus / RS-485 Integration Module',
    },
    summary: {
      ru: 'Двусторонняя интеграция с приточно-вытяжной вентиляцией, VRV/VRF-кондиционерами, фанкойлами и котельным оборудованием.',
      en: 'Bidirectional integration with fresh-air ventilation, VRV/VRF air conditioning, fan-coils, and boiler automation.',
    },
    channels: '2× RS-485 · Modbus RTU · HVAC',
    ledHint: {
      ru: 'Опрос датчиков CO₂ и управление притоком без задержек',
      en: 'Continuous CO₂ polling and precision airflow regulation',
    },
  },
  {
    id: 'rhx8',
    model: 'RHX8-S2',
    dinUnits: 4,
    rail: 'bottom',
    title: {
      ru: '8-канальный силовой релейный модуль',
      en: '8-Channel Power Relay Module',
    },
    summary: {
      ru: 'Коммутация групп освещения, электрокарнизов, тёплых полов и моторизованных шаровых кранов с аппаратной защитой контактов.',
      en: 'Switches lighting loads, motorized curtains, underfloor heating valves, and leak shutoff ball valves with contact protection.',
    },
    channels: 'CH1..CH8 · 8× 16A · 230V AC',
    ledHint: {
      ru: 'CH1..CH8 показывают состояние нагрузок · CH8 мигает при перекрытии крана',
      en: 'CH1..CH8 live load status · CH8 flashes during emergency valve shutoff',
    },
  },
  {
    id: 'dmd4',
    model: 'DMD4-S2',
    dinUnits: 3,
    rail: 'bottom',
    title: {
      ru: '4-канальный универсальный диммер',
      en: '4-Channel Universal Dimmer',
    },
    summary: {
      ru: 'Бесшумное фазовое и ШИМ-диммирование светодиодных лент и дизайнерских светильников без мерцания на минимальной яркости.',
      en: 'Silent phase-cut and PWM dimming for architectural LED strips and designer fixtures with flicker-free low-end dimming.',
    },
    channels: 'CH1..CH4 · 4× LED / TRIAC · 0–10V',
    ledHint: {
      ru: 'Плавная индикация уровня диммирования CH1..CH4',
      en: 'Proportional dimming level indicators across CH1..CH4',
    },
  },
  {
    id: 'psu24',
    model: 'БП 24В / ИБП',
    dinUnits: 3,
    rail: 'bottom',
    title: {
      ru: 'Промышленный блок питания 24 В с ИБП',
      en: 'Industrial 24V DC Power Supply with UPS',
    },
    summary: {
      ru: 'Стабилизированное питание шины CAN/i3 и резервирование от АКБ: защита от протечек WLS4 и краны сработают даже при отключении 220 В.',
      en: 'Stabilized 24V DC CAN/i3 supply with battery backup so WLS4 leak sensors and shutoff valves remain active during mains outages.',
    },
    channels: '24V DC · 5A · UPS · SCP',
    ledHint: {
      ru: 'PWR зелёный · резервный контур заряжен и готов к работе',
      en: 'PWR green · battery backup charged and online',
    },
  },
] as const;
