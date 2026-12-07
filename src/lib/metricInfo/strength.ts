import { defineMessages, messagesOf } from '../../i18n';

/*
 * 「?」浮层三段文案·力量域：strength_progress（单动作曲线与纪录）、strength_weeks（每周肌群）。
 *
 * 口径事实在 core 的 strength_progress：逐组记录来自运动详情，本机按固定规则汇总。
 */

const messages = defineMessages(
  {
    strength_progressWhat: '同一个动作一场一场练下来的重量、次数和容量，以及它的纪录。',
    strength_progressChart: '一场一个点，大点是刷新了纪录的那场（和它之前的全部历史比，第一场不算）。没有逐组记录的场次不画点，也不补数。',
    strength_progressHow: 'ZeppBridge 本机按逐组记录计算。容量 = 重量 × 次数，没录重量的组不算容量。估算 1RM 用 Epley 公式：重量 ×（1 + 次数 ÷ 30），只用 1–10 次的组，1 次就是那个重量本身；自重动作录的是附加重量，不估。它是推算，不是实测的极限重量。你起的名字、归并和肌群修正只改这里怎么看，Zepp 的原始动作编号不动。',
    strength_weeksWhat: '每周各肌群练了几组、多少容量；生理负荷是另一件事，单独看。',
    strength_weeksChart: '组数和容量只算主练肌群；辅助参与的组只显示在空心胶囊和人形的斜线上，不并进柱子。人形的深浅按这段时间练得最多的那块来分。',
    strength_weeksHow: 'ZeppBridge 本机计算：一组算在它的主肌群上，周从周一开始。生理负荷是手表给每场的训练负荷，按心率估算，和重量、组数没有换算关系。',
  },
  {
    strength_progressWhat: 'Weight, reps and volume for one exercise, session by session, plus its records.',
    strength_progressChart: 'One point per session; a large point is a session that set a record (against everything before it — the first session never counts). Sessions without set details get no point and nothing is filled in.',
    strength_progressHow: 'Computed here from the recorded sets. Volume = weight × reps; sets without a weight add no volume. Estimated 1RM uses the Epley formula, weight × (1 + reps ÷ 30), only from sets of 1–10 reps, and a single rep is the weight itself; bodyweight exercises record added weight, so they get no estimate. It is an estimate, not a tested max. Your names, merges and muscle corrections only change this view — Zepp’s original exercise codes stay as they are.',
    strength_weeksWhat: 'Sets and volume per muscle group each week; physiological load is a different thing and is shown on its own.',
    strength_weeksChart: 'Sets and volume count the primary muscle only; sets where a muscle assists appear as hollow chips and hatching on the figure, never in the bars. The figure is shaded relative to the most-trained muscle in this period.',
    strength_weeksHow: 'Computed here: a set counts toward its primary muscle, and weeks start on Monday. Physiological load is the watch’s training load per session, estimated from heart rate; it has no conversion to weight or sets.',
  },
  {
    strength_progressWhat: 'El peso, las repeticiones y el volumen de un mismo ejercicio, sesión a sesión, y sus marcas.',
    strength_progressChart: 'Un punto por sesión; el punto grande es una sesión con marca nueva (frente a todo lo anterior; la primera sesión no cuenta). Las sesiones sin series registradas no llevan punto y no se rellena nada.',
    strength_progressHow: 'Se calcula aquí, a partir de las series registradas. Volumen = peso × repeticiones; las series sin peso no suman volumen. El 1RM estimado usa la fórmula de Epley, peso × (1 + repeticiones ÷ 30), solo con series de 1 a 10 repeticiones, y una sola repetición es ese mismo peso; en los ejercicios con peso corporal se registra el peso añadido, así que no se estima. Es una estimación, no un máximo medido. Tus nombres, uniones y correcciones de músculo solo cambian esta vista: los códigos originales de Zepp no se tocan.',
    strength_weeksWhat: 'Las series y el volumen de cada grupo muscular por semana; la carga fisiológica es otra cosa y se muestra aparte.',
    strength_weeksChart: 'Las series y el volumen solo cuentan el músculo principal; las series en las que un músculo ayuda aparecen como etiquetas huecas y rayado en la figura, nunca en las barras. El tono de la figura es relativo al músculo más trabajado del periodo.',
    strength_weeksHow: 'Se calcula aquí: cada serie cuenta para su músculo principal y las semanas empiezan en lunes. La carga fisiológica es la carga de entrenamiento que el reloj da a cada sesión, estimada por frecuencia cardíaca; no se convierte en peso ni en series.',
  },
  'lib/metricInfo/strength',
);

/** 本域登记的指标 id（注册表完整性测试用）。 */
export const STRENGTH_METRICS = ['strength_progress', 'strength_weeks'] as const;

/** 按指标 id 取三段文案；认不出的 id 返回 null。 */
export const strengthInfo = (metric: string): { what: string; chart: string; how: string } | null => {
  if (!(STRENGTH_METRICS as readonly string[]).includes(metric)) return null;
  const t = messagesOf(messages) as Record<string, string>;
  return { what: t[`${metric}What`], chart: t[`${metric}Chart`], how: t[`${metric}How`] };
};
