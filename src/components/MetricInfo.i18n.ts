import { defineMessages, useMessages } from '../i18n';

/**
 * 「?」浮层的固定三段：这是什么 / 怎么算的与来源 / 怎么测得的。
 * 前两段的内容按指标 id 放在 `lib/metricInfo/` 各域文件里；这里只有浮层自己的骨架文案。
 */
export const metricInfoMessages = defineMessages(
  {
    about: (label: string) => `了解「${label}」`,
    sectionWhat: '这是什么',
    sectionHow: '怎么算的与来源',
    sectionTrust: '怎么测得的',
    trustChipTitle: '黑盒算法估算',
    excludedChipTitle: '你已让这项不参与分析',
    useInAnalysis: '参与分析',
    useInAnalysisHint: '关掉后这项照常显示、数据不删，只是不参与常态比较，也不交给 AI。',
    trustMeasured: '手表、体重秤这些设备直接测出来的。',
    trustComputed: '用测到的数和你的记录，按公开的公式算。',
    trustInferred: '手表根据传感器估算，适合看变化。',
    trustEstimated: 'Zepp 用自己的算法估算，算法和误差没有公开，和医院测的会有出入。',
  },
  {
    about: (label: string) => `About ${label}`,
    sectionWhat: 'What this is',
    sectionHow: 'How it is computed and where it comes from',
    sectionTrust: 'How it is measured',
    trustChipTitle: 'Black-box estimate',
    excludedChipTitle: 'You left this out of analysis',
    useInAnalysis: 'Use in analysis',
    useInAnalysisHint: 'When off, this still shows and no data is deleted; it is just left out of norm comparisons and is not given to any AI.',
    trustMeasured: 'Measured directly by a device such as the watch or a scale.',
    trustComputed: 'Worked out from readings and your own logs with a published formula.',
    trustInferred: 'Estimated by the watch from its sensors. Good for following changes.',
    trustEstimated: 'Estimated with Zepp’s own algorithm. The method and margin of error are unpublished, and lab results will differ.',
  },
  {
    about: (label: string) => `Sobre ${label}`,
    sectionWhat: 'Qué es',
    sectionHow: 'Cómo se calcula y de dónde viene',
    sectionTrust: 'Cómo se mide',
    trustChipTitle: 'Estimación de caja negra',
    excludedChipTitle: 'Dejaste esto fuera del análisis',
    useInAnalysis: 'Usar en el análisis',
    useInAnalysisHint: 'Si lo apagas, se sigue mostrando y no se borra nada; solo queda fuera de las comparaciones con tu norma y no se entrega a ninguna IA.',
    trustMeasured: 'Lo mide directamente un dispositivo, como el reloj o la báscula.',
    trustComputed: 'Se calcula con las lecturas y tus registros, con una fórmula publicada.',
    trustInferred: 'Lo estima el reloj con sus sensores. Sirve para seguir los cambios.',
    trustEstimated: 'Lo estima un algoritmo propio de Zepp. El método y el margen de error no se han publicado, y habrá diferencias con un laboratorio.',
  },
  // moduleId：让 src/i18n/locales/<locale>.ts 的语言包能覆盖这个模块。
  'components/MetricInfo',
);

export const useMetricInfoText = () => useMessages(metricInfoMessages);
