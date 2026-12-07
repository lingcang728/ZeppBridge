import type { LandingLocale } from '../../composables/useLandingLocale';

export interface ReelCopy {
  preparing: string;
  failed: string;
  retry: string;
  replay: string;
  pause: string;
  play: string;
}

const COPY: Record<LandingLocale, ReelCopy> = {
  ja: {
    preparing: 'デモを準備しています',
    failed: 'デモを続行できませんでした',
    retry: '再試行',
    replay: 'もう一度再生',
    pause: '一時停止',
    play: '再生',
  },
  ca: {
    preparing: 'Preparant la demostració',
    failed: 'No s’ha pogut continuar la demostració',
    retry: 'Tornar-ho a provar',
    replay: 'Tornar a reproduir',
    pause: 'Posar en pausa',
    play: 'Reproduir',
  },
  pl: {
    preparing: 'Przygotowywanie wersji demonstracyjnej',
    failed: 'Nie udało się kontynuować wersji demonstracyjnej',
    retry: 'Ponów próbę',
    replay: 'Odtwórz ponownie',
    pause: 'Wstrzymaj',
    play: 'Odtwórz',
  },

  // 繁體中文（台灣）文案。
  'zh-TW': { preparing: '正在準備展示', failed: '展示暫時無法繼續', retry: '重試', replay: '重播', pause: '暫停', play: '播放' },
  zh: {
    preparing: '正在准备演示',
    failed: '演示暂时未能继续',
    retry: '重试',
    replay: '重播',
    pause: '暂停',
    play: '播放',
  },
  ko: { preparing: '예시를 준비하는 중', failed: '예시를 계속할 수 없습니다', retry: '다시 시도', replay: '다시 재생', pause: '일시정지', play: '재생' },
  en: {
    preparing: 'Preparing demo',
    failed: 'The demo could not continue',
    retry: 'Retry',
    replay: 'Replay',
    pause: 'Pause',
    play: 'Play',
  },
  es: {
    preparing: 'Preparando la demostración',
    failed: 'La demostración no pudo continuar',
    retry: 'Reintentar',
    replay: 'Repetir',
    pause: 'Pausar',
    play: 'Reproducir',
  },
  de: {
    preparing: 'Demo wird vorbereitet',
    failed: 'Die Demo konnte nicht fortgesetzt werden',
    retry: 'Wiederholen',
    replay: 'Erneut abspielen',
    pause: 'Pause',
    play: 'Abspielen',
  },
  fr: {
    preparing: 'Préparation de la démo',
    failed: 'La démo n’a pas pu continuer',
    retry: 'Réessayer',
    replay: 'Rejouer',
    pause: 'Pause',
    play: 'Lecture',
  },
  nl: {
    preparing: 'Demo voorbereiden',
    failed: 'De demo kon niet worden voortgezet',
    retry: 'Opnieuw proberen',
    replay: 'Opnieuw afspelen',
    pause: 'Pauzeren',
    play: 'Afspelen',
  },
  'pt-BR': {
    preparing: 'Preparando a demonstração',
    failed: 'Não foi possível continuar a demonstração',
    retry: 'Tentar novamente',
    replay: 'Repetir',
    pause: 'Pausar',
    play: 'Reproduzir',
  },
  'pt-PT': {
    preparing: 'A preparar a demonstração',
    failed: 'A demonstração não pôde continuar',
    retry: 'Tentar novamente',
    replay: 'Repetir',
    pause: 'Pausa',
    play: 'Reproduzir',
  },
  ru: {
    preparing: 'Подготовка демонстрации',
    failed: 'Демонстрацию не удалось продолжить',
    retry: 'Повторить',
    replay: 'Повторить воспроизведение',
    pause: 'Пауза',
    play: 'Воспроизвести',
  },
  'hi-IN': {
    preparing: 'डेमो तैयार किया जा रहा है',
    failed: 'डेमो आगे नहीं बढ़ सका',
    retry: 'पुनः प्रयास करें',
    replay: 'फिर से चलाएं',
    pause: 'रोकें',
    play: 'चलाएं',
  },
  it: {
    preparing: 'Preparazione della demo',
    failed: 'Impossibile continuare la demo',
    retry: 'Riprova',
    replay: 'Riavvia',
    pause: 'Pausa',
    play: 'Riproduci',
  },
};

export const reelCopy = (locale: LandingLocale): ReelCopy => COPY[locale] ?? COPY.en;
