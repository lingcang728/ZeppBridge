//! 血检年龄（PhenoAge）。和身体年龄分开算、分开显示，两边不合并。
//!
//! Levine 2018（doi 10.18632/aging.101414）表 1 与补充材料 1：NHANES III，20–84 岁，9 项血检 + 实际年龄。
//! 单位：白蛋白 g/L、肌酐 µmol/L、血糖 mmol/L、CRP mg/dL、淋巴细胞 %、MCV fL、RDW %、ALP U/L、白细胞 10³/µL。

use serde::{Deserialize, Serialize};

pub const PHENOAGE_RANGE: (f64, f64) = (20.0, 85.0);

/// 一次体检里用得到的 9 项。CRP 按化验单常用的 **mg/L** 存，公式里再换算。
#[derive(Debug, Clone, Copy, PartialEq, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct LabValues {
    pub albumin_g_l: f64,
    pub creatinine_umol_l: f64,
    pub glucose_mmol_l: f64,
    pub crp_mg_l: f64,
    pub lymphocyte_pct: f64,
    pub mcv_fl: f64,
    pub rdw_pct: f64,
    pub alp_u_l: f64,
    pub wbc_10e9_l: f64,
}

impl LabValues {
    /// 填错单位的常见情形要在这里拦住（白蛋白填成 4.5、血糖填成 90）。
    pub fn plausible(&self) -> bool {
        [
            (self.albumin_g_l, 15.0, 65.0),
            (self.creatinine_umol_l, 15.0, 1500.0),
            (self.glucose_mmol_l, 1.5, 40.0),
            (self.crp_mg_l, 0.0, 400.0),
            (self.lymphocyte_pct, 1.0, 90.0),
            (self.mcv_fl, 50.0, 140.0),
            (self.rdw_pct, 8.0, 35.0),
            (self.alp_u_l, 5.0, 1500.0),
            (self.wbc_10e9_l, 0.5, 60.0),
        ]
        .iter()
        .all(|(value, low, high)| value.is_finite() && (low..=high).contains(&value))
    }
}

/// `age` 是抽血那天的实际年龄。超出原研究的年龄范围不给数。
pub fn phenoage(labs: &LabValues, age: f64) -> Option<f64> {
    if !(PHENOAGE_RANGE.0..PHENOAGE_RANGE.1).contains(&age) || !labs.plausible() {
        return None;
    }
    // 检测下限以下常报 0 或「<0.5」：对数前垫到 0.1 mg/L。
    let crp_mg_dl = labs.crp_mg_l.max(0.1) / 10.0;
    let xb = -19.907 - 0.0336 * labs.albumin_g_l
        + 0.0095 * labs.creatinine_umol_l
        + 0.1953 * labs.glucose_mmol_l
        + 0.0954 * crp_mg_dl.ln()
        - 0.0120 * labs.lymphocyte_pct
        + 0.0268 * labs.mcv_fl
        + 0.3306 * labs.rdw_pct
        + 0.00188 * labs.alp_u_l
        + 0.0554 * labs.wbc_10e9_l
        + 0.0804 * age;
    // 原文先算 10 年死亡率 M = 1 − exp(−h)，再取 −ln(1 − M)：两步互逆，直接用 h，免得 M 贴近 1 时丢精度。
    const GAMMA: f64 = 0.007_692_7;
    let hazard = xb.exp() * ((120.0 * GAMMA).exp() - 1.0) / GAMMA;
    let age = 141.502_25 + (0.005_53 * hazard).ln() / 0.090_165;
    age.is_finite().then_some(age)
}
