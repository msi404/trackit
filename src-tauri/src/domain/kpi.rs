//! Developer sprint score, December 2026 draft. Percentages stay unrounded.
use thiserror::Error;

#[derive(Debug, Error, PartialEq)]
pub enum Invalid {
    #[error("Done sub-tasks cannot exceed assigned sub-tasks.")]
    Achievement,
    #[error("Enter a positive team total and no more completed items than the total.")]
    Team,
    #[error("Enter a positive number of working days and no more logged days than working days.")]
    Worklog,
    #[error("Each assessment must be between 0 and 100.")]
    Assessment,
}

pub type Count = Option<u32>;

pub struct Sprint {
    pub assigned: Count,
    pub done: Count,
    pub review_returns: Count,
    pub qa_returns: Count,
    pub team_done: Count,
    pub team_total: Count,
    pub bugs: Count,
    pub findings: Count,
    pub days_logged: Count,
    pub working_days: Count,
    pub assessments: [Option<f64>; 3],
}

pub struct Scores {
    pub percentages: [Option<f64>; 6],
    pub contributions: [Option<f64>; 6],
    pub measured: Option<f64>,
    pub overall: Option<f64>,
    pub insufficient: bool,
}

pub const WEIGHTS: [u8; 6] = [40, 20, 10, 10, 10, 10];

fn ratio(value: Count, total: Count, error: Invalid) -> Result<Option<f64>, Invalid> {
    match (value, total) {
        (_, Some(0)) => Err(error),
        (Some(n), Some(d)) if n > d => Err(error),
        (Some(n), Some(d)) => Ok(Some(100.0 * f64::from(n) / f64::from(d))),
        _ => Ok(None),
    }
}

pub fn level(score: f64) -> &'static str {
    if score >= 95.0 {
        "Excellent"
    } else if score >= 85.0 {
        "Expected"
    } else if score >= 70.0 {
        "Minimum"
    } else {
        "Below minimum"
    }
}

impl Sprint {
    pub fn score(&self) -> Result<Scores, Invalid> {
        let n = self.assigned.filter(|n| *n > 0).map(f64::from);
        if self.assigned == Some(0) && self.done.is_some_and(|done| done > 0) {
            return Err(Invalid::Achievement);
        }
        let achievement = ratio(
            self.done,
            self.assigned.filter(|n| *n > 0),
            Invalid::Achievement,
        )?;
        let quality = match (n, self.review_returns, self.qa_returns) {
            (Some(n), Some(review), Some(qa)) => {
                Some(100.0 * n / (n + f64::from(review) + f64::from(qa)))
            }
            _ => None,
        };
        let team = ratio(self.team_done, self.team_total, Invalid::Team)?;
        let bug_score = match (n, self.bugs, self.findings) {
            (Some(n), Some(bugs), Some(half)) => {
                Some((100.0 - 100.0 * (f64::from(bugs) + 0.5 * f64::from(half)) / n).max(0.0))
            }
            _ => None,
        };
        let worklog = ratio(self.days_logged, self.working_days, Invalid::Worklog)?;
        if self
            .assessments
            .iter()
            .flatten()
            .any(|n| !(0.0..=100.0).contains(n))
        {
            return Err(Invalid::Assessment);
        }
        let manual = self
            .assessments
            .into_iter()
            .sum::<Option<f64>>()
            .map(|sum| sum / 3.0);
        let percentages = [achievement, quality, team, bug_score, worklog, manual];
        let insufficient = self.assigned.is_some_and(|count| count < 5);
        let contributions =
            std::array::from_fn(|i| percentages[i].map(|p| p * f64::from(WEIGHTS[i]) / 100.0));
        let points = contributions[..5]
            .iter()
            .copied()
            .sum::<Option<f64>>()
            .filter(|_| !insufficient);
        Ok(Scores {
            percentages,
            contributions,
            measured: points.map(|sum| sum / 0.9),
            overall: points
                .zip(contributions[5])
                .map(|(sum, manual)| sum + manual),
            insufficient,
        })
    }
}

#[cfg(test)]
mod tests {
    use super::*;
    fn example() -> Sprint {
        Sprint {
            assigned: Some(10),
            done: Some(9),
            review_returns: Some(1),
            qa_returns: Some(1),
            team_done: Some(36),
            team_total: Some(40),
            bugs: Some(1),
            findings: Some(0),
            days_logged: Some(9),
            working_days: Some(10),
            assessments: [Some(70.), Some(80.), Some(90.)],
        }
    }
    #[test]
    fn measured_and_assessed_follow_the_draft() {
        let mut input = example();
        let s = input.score().unwrap();
        assert!((s.measured.unwrap() - 88.5185185185).abs() < 1e-8);
        assert!((s.overall.unwrap() - 87.6666666667).abs() < 1e-8);
        input.assessments[1] = None;
        let partial = input.score().unwrap();
        assert_eq!(partial.measured, s.measured);
        assert!(partial.overall.is_none());
        input.qa_returns = None;
        assert!(input.score().unwrap().measured.is_none());
    }
    #[test]
    fn caps_bug_rate_counts_half_findings_and_respects_minimum() {
        let mut input = example();
        input.findings = Some(1);
        assert_eq!(input.score().unwrap().percentages[3], Some(85.));
        input.bugs = Some(16);
        assert_eq!(input.score().unwrap().percentages[3], Some(0.));
        for n in [0, 4, 5] {
            input.assigned = Some(n);
            input.done = Some(n);
            let s = input.score().unwrap();
            assert_eq!(s.insufficient, n < 5);
            assert_eq!(s.overall.is_some(), n >= 5);
            assert_eq!(s.measured.is_some(), n >= 5);
        }
        assert_eq!(
            [69.99, 70., 85., 95.].map(level),
            ["Below minimum", "Minimum", "Expected", "Excellent"]
        );
    }
    #[test]
    fn rejects_invalid_ratios_and_partial_assessments() {
        let mut input = example();
        input.done = Some(11);
        assert_eq!(input.score().err(), Some(Invalid::Achievement));
        input.done = None;
        input.team_total = Some(0);
        assert_eq!(input.score().err(), Some(Invalid::Team));
        input.team_total = None;
        input.days_logged = Some(12);
        assert_eq!(input.score().err(), Some(Invalid::Worklog));
        input.days_logged = None;
        input.assessments = [None, Some(102.), None];
        assert_eq!(input.score().err(), Some(Invalid::Assessment));
    }
}
