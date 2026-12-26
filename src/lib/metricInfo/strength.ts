import { defineMessages, messagesOf } from '../../i18n';

/*
 * 「?」浮层两段文案·力量域：strength_progress（单动作曲线与纪录）、strength_weeks（每周肌群）。
 *
 * 口径事实在 core 的 strength_progress：逐组记录来自运动详情，本机按固定规则汇总。
 */

const messages = defineMessages(
  {
    strength_progressWhat: '同一个动作，每次练的重量、次数和总量，还有最好成绩。',
    strength_progressHow: '总量 = 重量 × 次数。估算 1RM = 重量 ×（1 + 次数 ÷ 30），取 10 次以内的组（Epley 公式）。',
    strength_weeksWhat: '每周每个部位练了几组、练了多少量。',
    strength_weeksHow: '一组算在主要练到的部位上，一周从周一开始。',
  },
  {
    strength_progressWhat: 'Weight, reps and volume for one exercise each time you train it, plus your bests.',
    strength_progressHow: 'Volume = weight × reps. Estimated 1RM = weight × (1 + reps ÷ 30), from sets of up to 10 reps (Epley).',
    strength_weeksWhat: 'Sets and volume for each muscle group, week by week.',
    strength_weeksHow: 'Each set counts toward its main muscle. Weeks start on Monday.',
  },
  {
    strength_progressWhat: 'El peso, las repeticiones y el volumen de un ejercicio en cada sesión, y tus mejores marcas.',
    strength_progressHow: 'Volumen = peso × repeticiones. 1RM estimada = peso × (1 + repeticiones ÷ 30), con series de hasta 10 repeticiones (Epley).',
    strength_weeksWhat: 'Las series y el volumen de cada grupo muscular, semana a semana.',
    strength_weeksHow: 'Cada serie cuenta para su músculo principal. La semana empieza el lunes.',
  },
  'lib/metricInfo/strength',
);

/** 本域登记的指标 id（注册表完整性测试用）。 */
export const STRENGTH_METRICS = ['strength_progress', 'strength_weeks'] as const;

/** 按指标 id 取两段文案；认不出的 id 返回 null。 */
export const strengthInfo = (metric: string): { what: string; how: string } | null => {
  if (!(STRENGTH_METRICS as readonly string[]).includes(metric)) return null;
  const t = messagesOf(messages) as Record<string, string>;
  return { what: t[`${metric}What`], how: t[`${metric}How`] };
};
