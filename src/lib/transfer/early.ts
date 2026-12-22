/* 换机恢复后的第一次启动：在任何模块读本机偏好之前，把换机包里带来的写进去。
 * 见 main.ts 的导入顺序。 */
import { applyStashedPreferences } from './preferences';

try {
  applyStashedPreferences();
} catch { /* 本机存储不可用：保持默认。 */ }
