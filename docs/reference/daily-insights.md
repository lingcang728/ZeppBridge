# Daily log and nudges: how they are worked out

[简体中文](daily-insights.zh-CN.md)

Everything here is computed on your computer and sent nowhere. When there is not enough data, the app says how much is missing instead of filling it in.

## Caffeine

Typical content per 100 mL, in milligrams: americano 44.5, espresso 134, tea 22, cola 10.8 and energy drinks 32, from the [EFSA 2015 opinion on the safety of caffeine](https://efsa.onlinelibrary.wiley.com/doi/10.2903/j.efsa.2015.4102); milk tea 32, from the 2013 tests by Hong Kong's Centre for Food Safety and Consumer Council; latte 33, one espresso made up to 240 mL. A real cup can differ a lot, so you can enter the milligrams yourself.

What is left at bedtime uses a one-compartment model: it peaks after about 45 minutes, then halves every half-life. The default half-life is 5 hours, adjustable from 2 to 10. Bedtime is your median over the last 28 days, or 23:00 with fewer than 5 nights.

## Water

The default goal is 2.0 L, the amount adult men get from drinks in the [EFSA 2010 reference values](https://efsa.onlinelibrary.wiley.com/doi/10.2903/j.efsa.2010.1459) (1.6 L for women). You can change it. Coffee, tea and other drinks count too, and their share is shown.

## Off your usual

Last night's resting heart rate, HRV and breathing rate (plus the skin temperature and blood oxygen scores when present) are compared with the median of your own previous weeks and scaled by a robust spread. Only shifts in the unfavourable direction count. With fewer than 14 nights the card only says it is still learning your usual. Possible reasons come only from what was recorded: the previous day's load, a late night, bedtime tags and travel events. It is not a diagnosis; you can answer "I do feel unwell" or "I'm fine".

## Links

Days with something minus days without it, for sleep score, night HRV, night resting heart rate and readiness. Each side needs at least 5 days. The range is the middle 95% of 2,000 bootstrap resamples; if it crosses zero, the app says there is no clear difference. A day counts as "without" only if something was logged that day and this was not. Happening together does not mean one caused the other.

## Effort %

Each workout gets a Banister TRIMP from its average heart rate (minutes × heart rate reserve share × 0.64·e^(1.92×share)). A day's sum is put on a log scale and divided by the 95th percentile of your own training days in the last 90 days, capped at 100. It needs a maximum heart rate, a resting heart rate and at least 10 training days.

## Sleep needed tonight

Your usual sleep (28-night median, kept within the [7–9 hours recommended for adults](https://doi.org/10.1016/j.sleh.2014.12.010)), plus what you owe from the last 7 nights (repaid over four nights, at most 1 hour a night), plus up to half an hour after a hard day. There is no agreed formula for the last two, so treat the total as a rough estimate.

## Period

You mark days on a calendar; days with at most two blank days between them belong to the same period. After three logged periods the app estimates the next one as a range of dates, wider when recent cycles differ more. It must not be used for contraception or to tell whether you are pregnant. This log never goes into anything prepared for AI, and neither the CLI nor MCP can read it; it is included in database backups, the move-to-a-new-computer package and the "my records" export.
