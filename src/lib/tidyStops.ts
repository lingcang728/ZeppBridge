/** 有的语言日期、单位自带句点（2025 г.、39 Min.），落在句末会变成两个：收成一个，省略号不动。 */
export const tidyStops = (text: string): string => text.replace(/(^|[^.])\.\.(?=\s|$)/g, '$1.');
