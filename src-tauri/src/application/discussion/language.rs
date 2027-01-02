//! Extract typed evidence from each statement. The whole ticket is reduced
//! separately so a late reply can challenge or complete an earlier report.
use super::semantic;
use crate::{
    application::Link,
    domain::{Area, Signal},
};
use Signal::*;
use regex::{Regex, RegexSet};
use std::{collections::BTreeSet, sync::LazyLock};
use unicode_normalization::{UnicodeNormalization, char::is_combining_mark};

#[derive(Default)]
pub(super) struct Evidence {
    pub signals: BTreeSet<Signal>,
    pub denied: BTreeSet<Area>,
    pub keys: BTreeSet<String>,
    pub expected: Option<String>,
    pub actual: Option<String>,
    pub mentions_pending: bool,
    pub retrospective: bool,
    pub follow_up: bool,
    list_of_failures: bool,
}

impl Evidence {
    pub fn has(&self, signal: Signal) -> bool {
        self.signals.contains(&signal)
    }
}

// Compile the patterns together once. Match word boundaries, never arbitrary
// fragments inside words like "debug", or "business" inside a ticket URL.
macro_rules! patterns {
    ($($name:ident => [$($pattern:literal),+ $(,)?]),+ $(,)?) => {
        #[derive(Clone, Copy)]
        enum Hint { $($name),+ }
        static PATTERNS: LazyLock<RegexSet> = LazyLock::new(|| {
            RegexSet::new([$(format!(r"\b(?:{})\b", [$($pattern),+].join("|"))),+])
                .expect("validated discussion patterns")
        });
    }
}

patterns! {
    Pending => [
        r"pending|معلق|للمعلق|تعليق التذكرة|بندنك",
        r"بانتظار",
    ],
    Accidental => [
        r"by mistake|in error|accidental(?:ly)?|mistakenly|unintentionally",
        r"wrong status|misclick(?:ed)?|بالخطا|عن طريق الخطا",
        r"بالغلط|سهوا",
    ],
    Retrospective => [
        r"was pending|went (?:to|into) pending|reason for (?:the )?pending",
        r"previous (?:move|return)|earlier (?:return|move|pending)",
        r"why (?:i|we) moved|had moved|سبب التعليق",
        r"كانت معلقة",
    ],
    FollowUp => [
        r"root cause|turned out|turns out|actually",
        r"confirmed (?:that|this|the)|earlier (?:issue|failure)",
        r"initial report|upon investigation|after (?:checking|investigation)",
        r"سبب المشكلة",
    ],
    Unrelated => [
        r"unrelated|separate (?:issue|ticket|problem)",
        r"different ticket|out of scope|غير مرتبط",
    ],
    Dispute => [
        r"not (?:actually )?(?:a |an )?(?:bug|defect|regression|issue)",
        r"no actual (?:bugs?|defects?)|false (?:alarm|positive)",
        r"working as (?:designed|intended)|behaviou?r is (?:correct|by design)",
        r"(?:works|working) as expected by design",
        r"ليست? (?:مشكلة|خطا)|لا يوجد (?:خلل|خطا)",
        r"حسب التصميم",
    ],
    ClosedQuestion => [
        r"(?:business|product) (?:decision|question|approval) (?:was |is |has been )?(?:answered|approved|made|confirmed|documented|received|resolved)",
        r"(?:already|previously) (?:decided|approved|answered)",
        r"(?:no|without) (?:a )?(?:decision|approval|required clarification) (?:required|needed)",
    ],
    Positive => [
        r"works (?:as expected|correctly|now)|(?:as expected|successfully|by design|working correctly|all good|everything works|passed all tests)",
        r"لا يوجد خلل|تعمل بشكل صحيح",
    ],
    Uncertain => [
        r"if|suppose|whether|might|possibly|maybe",
        r"hypothetical|not sure|could be|ربما",
    ],
    Outcome => [
        r"lost|missing|broken|erased|empty|blank",
        r"white|disappear[a-z]*|vanish[a-z]*|wrong",
        r"gone|nothing|incorrect|duplicate[a-z]*",
        r"error[a-z]*|stuck|crash[a-z]*|fail[a-z]*",
        r"invalid|twice|freez[a-z]*|unexpected[a-z]*",
        r"hangs|frozen|unresponsive|cannot|unable",
        r"timeout|denied",
    ],
    Resolved => [
        r"fixed|no longer (?:fails?|occurs?|reproducible)",
        r"(?:test|retest|verification|qa|checks?) (?:is |has |now )?(?:passing|passed|successful)",
        r"(?:now |already )?(?:resolved|deployed successfully)",
        r"(?:fix|patch) (?:is |has )?(?:live|shipped|deployed)",
        r"تم (?:الاصلاح|الحل|حل المشكلة)|نجح الاختبار",
    ],
    Negated => [
        r"no (?:more |new )?(?:bugs?|defects?|errors?|regressions?|issues?|failures?)",
        r"(?:cannot|could not|can t|couldn t|unable to|did not|didn t) reproduce",
        r"no longer (?:blocked|waiting)|not (?:blocked|waiting|failing|a failure)",
        r"no changes required|no need (?:to|for)",
        r"(?:no|without) (?:further )?(?:changes? required|fixes? required|clarification)",
        r"(?:is|are) (?:already )?(?:answered|clear)",
        r"not (?:a )?business (?:question|decision)",
        r"not (?:an? )?(?:accident|mistake|accidental|misclick|dependency|blocker|environment issue|deployment delay)|not by mistake",
        r"no (?:dependency|blocker|deployment delay|access issue)|no longer (?:need|missing)|not missing",
        r"not (?:moved|an? (?:test )?environment (?:issue|outage))|did not move|didn t move|(?:do not|don t|does not|doesn t) need",
        r"no (?:test )?environment (?:issue|outage)|no (?:missing|need for) (?:permissions?|access|test data)|not a deployment issue",
        r"ليس بالخطا|لا ننتظر|لا يوجد عائق",
        r"لم يتم تكرار|لا توجد مشكلة|لا نحتاج",
    ],
    Decision => [
        r"business (?:question|decision)|product decision",
        r"pending (?:product|ba|po) (?:confirmation|feedback)",
        r"(?:awaiting|pending|need) (?:a |the )?(?:product|business) approval",
        r"(?:awaiting|waiting (?:on|for)|need (?:a )?(?:decision |confirmation )?from) (?:the )?(?:product owner|business analyst|po|ba|business team|client approval)",
        r"(?:unclear|missing|conflicting|undefined) (?:business )?(?:requirements?|acceptance criteria)",
        r"(?:requirements?|acceptance criteria) (?:are |is )?(?:missing|unclear|ambiguous|incomplete|undefined|conflicting)",
        r"قرار من|محلل الاعمال|توضيح المتطلب|قرار العمل|قرار البزنس",
        r"موافقة (?:العميل|صاحب المنتج)|متطلبات غير واضحة",
    ],
    Requirement => [
        r"requirements?|acceptance criteria|product owner",
        r"business analyst|business (?:logic|rule|rules|policy)",
        r"in scope|mandatory|optional|required field",
        r"permitted|allowed|eligible|policy|صلاحيات",
        r"شرط القبول|متطلبات|الزامي|اختياري|قواعد العمل",
    ],
    Choice => [
        r"should (?:we|the|this|users?|guests?|customers?|it) (?:allow|include|exclude|show|display|hide|support|require|keep|remove|change|accept|permit|prevent|enable|disable|charge)",
        r"do we (?:allow|include|exclude|require|charge|need to support)",
        r"can we (?:drop|remove|allow)|which requirement",
        r"confirm (?:the )?(?:requirements?|expected behaviou?r)",
        r"(?:who|what) should|هل يجب|هل نسمح",
    ],
    Clarify => [
        r"(?:please|can you|could you|kindly) (?:clarify|explain)",
        r"(?:needs?|require[sd]?) (?:more |further |a )?clarification",
        r"clarification (?:is )?(?:needed|required)",
        r"how (?:do i|can (?:we|i)|to|should (?:we|i)) (?:test|verify|reproduce|access|log in|sign in)",
        r"(?:share|provide|send)(?: [a-z0-9]+){0,7} (?:repro(?:duction)? steps|steps (?:to|for)|steps to reproduce|test (?:data|account|setup|credentials))",
        r"يرجي توضيح|يرجى توضيح|بحاجة لتوضيح|استفسار|(?:احتاج|يحتاج|نحتاج) توضيح",
        r"كيف (?:اختبر|اعيد|يمكنني)|ممكن توضح",
    ],
    Testing => [
        r"(?:steps?|instructions?) (?:for testing|to (?:test|reproduce|verify))",
        r"test (?:account|data|environment|setup|credentials)",
        r"for testing|for this test|how to (?:test|verify|reproduce)",
        r"(?:qa|i|we) (?:find|test|verify|reproduce)",
        r"reproduction steps|خطوات (?:اعادة|الاختبار)",
        r"بيانات الاختبار",
    ],
    Request => [r"(?:please|kindly|clarify|confirm|awaiting|waiting|need|needs|should|could you|can you|which|how|where|decide|unspecified|undefined|unclear|هل|كيف|اين|ما هي)"],
    Expected => [
        r"expected (?:result|behaviou?r|output)",
        r"expected to|المتوقع|النتيجة المتوقعة",
    ],
    Actual => [
        r"actual (?:result|behaviou?r|output)|observed (?:result|behaviou?r)",
        r"الفعلي|النتيجة الفعلية",
    ],
    Failure => [
        r"(?:confirmed|reproducible|found(?: a)?|functional|reported) (?:bug|defect|regression)",
        r"(?:bugs?|defects?|regressions?) (?:found|confirmed|(?:have been |were )?(?:raised|reported|identified))",
        r"(?:qa(?: verification)?|verification|acceptance criteria|retest|testing|tests?|validation) (?:has |still )?(?:failed|fails?|failing)",
        r"(?:fails?|failed) (?:qa|verification|acceptance criteria)",
        r"(?:throws?|returns?|returned|getting|got|shows?|responds? with) (?:an? |http )?(?:error|[45]\d\d)",
        r"(?:crashes|freezes|times out|hangs|stops working) (?:when|every|on|after)",
        r"(?:cannot|can t|unable to) (?:save|login|log in|submit|upload|select|delete|open|edit|checkout)",
        r"(?:button|page|screen) (?:is )?(?:unresponsive|blank|frozen)",
        r"(?:backend|frontend|api|ui|this is a|there is a|new) (?:defect|bug|regression)",
        r"(?:qa|verification|validation) (?:failure|rejected)",
        r"(?:does not|doesn t) (?:work|match|save|load|respond|open|update|redirect)",
        r"(?:still|keeps) (?:failing|crashing|broken)",
        r"(?:wrong|incorrect|unexpected) (?:behaviou?r|result|value|calculation)",
        r"(?:stays|shows|displays|returns|redirects|gets|remains|received)(?: [a-z0-9]+){0,12} instead of",
        r"خطا برمجي|فشل (?:التحقق|اختبار|الاختبار|الفحص)",
        r"لا يعمل|نتيجة خاطئة|خلل برمجي",
    ],
    ReportHeading => [r"bugs|problems|defects|issues found|test failures"],
    Delay => [
        r"blocked (?:by|on|until)|waiting (?:for|on)",
        r"(?:pending|on hold) (?:until|due to|because of)",
        r"(?:waiting|blocked) pending|depends on",
        r"need(?:s)? (?:the )?(?:backend|frontend) (?:fix|change)",
        r"until (?:the )?(?:backend|frontend|api)",
        r"as soon as the backend|once the backend is ready",
        r"بانتظار|ننتظر|متوقف علي|متوقف على",
    ],
    Backend => [
        r"backend|back end|server side|api(?:s)?",
        r"endpoint|الباك اند|الباكند|الخادم",
    ],
    Frontend => [
        r"frontend|front end|client side|ui|الفرونت اند",
        r"الواجهة",
    ],
    BackendCause => [
        r"(?:issue|bug|defect|problem|failure|cause|fix|error) (?:is |lies )?(?:on|in|from|with) (?:the )?(?:backend|back end|api|server side)",
        r"on the backend side|(?:backend|back end|api|server side) (?:issue|defect|fix|bug|problem|failure|is (?:broken|down|responsible)|returns|responds|sends)",
        r"calling the apis? directly|(?:المشكلة|الخلل) (?:في|من) (?:الباك اند|الباكند|الخادم)",
    ],
    FrontendCause => [
        r"(?:issue|bug|defect|problem|failure|cause|fix|error) (?:is |lies )?(?:on|in|from|with) (?:the )?(?:frontend|front end|ui|client side)",
        r"on the frontend side|(?:frontend|front end|ui|client side) (?:issue|defect|fix|bug|problem|failure|is (?:broken|responsible))",
        r"(?:المشكلة|الخلل) (?:في|من) الواجهة",
    ],
    NoFrontend => [
        r"(?:no (?:further )?(?:frontend|front end|ui|client side) (?:changes?|fixes?|work|issue|defect|bug)|not (?:a |the |on the |in the )?(?:frontend|front end|ui|client side))",
        r"(?:frontend|front end|ui) (?:is (?:fine|correct)|works correctly)",
        r"ليست? (?:من|في) الواجهة",
    ],
    NoBackend => [
        r"(?:no (?:further )?(?:backend|back end|api|server side) (?:changes?|fixes?|work|issue|defect|bug)|not (?:a |the |on the |in the )?(?:backend|back end|api|server side))",
        r"(?:backend|back end|api) (?:is (?:fine|correct)|works correctly)",
        r"ليست? (?:من|في) (?:الباك اند|الباكند|الخادم)",
    ],
    Environment => [
        r"(?:test|qa|staging|uat|dev) (?:environment|env|server) (?:is |was )?(?:still )?(?:down|broken|unavailable|offline|misconfigured|unstable|not working|not ready|not available|unreachable)",
        r"(?:waiting for|awaiting) (?:the )?(?:test|qa|staging|uat|dev) (?:environment|env|server) (?:to be ready|to come back|to recover)",
        r"(?:staging|uat) is (?:down|offline|unavailable)|environment (?:issue|outage|is down)",
        r"بيئة (?:الاختبار|الفحص|التست) (?:متوقفة|لا تعمل|غير متاحة|معطلة)",
    ],
    Access => [
        r"(?:no|missing|need|needs|without|lack|waiting for|awaiting|requesting) (?:the |a |an )?(?:vpn |qa |test |required )?(?:access|permissions?|credentials|test account)",
        r"(?:do not|don t|doesn t|does not) have (?:the )?(?:access|permissions?|credentials)",
        r"(?:access|permission) (?:was |is )?denied (?:to|for) (?:the )?(?:test environment|qa environment|staging|vpn|uat|dev environment)",
        r"(?:credentials|permissions?|test account|access) (?:are |is |was )?(?:missing|invalid|unavailable|not granted|not provided|not configured|pending)",
        r"(?:cannot|can t|unable to) access (?:the )?(?:test environment|qa environment|staging|vpn|uat|dev environment)",
        r"(?:grant|provide|share|send|give) (?:us |me |the )?(?:test |qa )?(?:access|credentials|permissions?)",
        r"لا (?:املك|توجد|تتوفر) (?:لدي )?(?:صلاحية|صلاحيات|الصلاحيات)|(?:احتاج|نحتاج|بانتظار) (?:منح |تفعيل )?(?:صلاحيات|صلاحية|الصلاحيات|بيانات الدخول)",
    ],
    TestData => [
        r"(?:test|testing|seed|sample) data (?:is |are |was )?(?:missing|invalid|unavailable|incomplete|not available|not ready|not provided)",
        r"(?:missing|need|needs|no|without|waiting for|awaiting|provide|share|send|prepare) (?:the |more |some |valid )?(?:test|testing|seed|sample) data",
        r"بيانات (?:الاختبار|الفحص|التست) (?:غير متوفرة|غير متاحة|ناقصة|مفقودة)|(?:نحتاج|احتاج|بانتظار) (?:توفير )?بيانات (?:الاختبار|الفحص|التست)",
    ],
    Deployment => [
        r"(?:awaiting|waiting for|waiting on|pending|blocked by|blocked on|until) (?:the |a |an )?(?:next |qa |dev |uat |staging |backend |frontend )?(?:deploy|deployment|release|rollout)",
        r"(?:waiting for|awaiting|blocked until|until)(?: [a-z0-9]+){0,9} (?:deployed|deploy|released|published)",
        r"(?:fix|build|changes?|patch|feature|ticket|version|code) (?:is |has |have |was |are )?not (?:yet )?(?:been )?(?:deployed|released|published)",
        r"(?:hasn t|haven t) been deployed|not deployed yet",
        r"(?:deployment|rollout|release) (?:is |was )?(?:pending|delayed|blocked|delay)|not yet deployed",
        r"(?:بانتظار|ننتظر|لحين) (?:رفع|نشر|النشر|التحديث|الديبلوي)|لم يتم (?:نشر|رفع) (?:التحديث|التعديلات|النسخة)",
    ],
    Blocker => [
        r"(?:blocked by|blocked on|depends on|waiting for|waiting on|awaiting|pending until) (?:the |a |another )?(?:ticket|task|service|dependency|integration|vendor|external service|third party|api|backend|frontend|other team|another team)",
        r"(?:external|upstream|unresolved) dependency|dependency (?:is )?blocking|blocking ticket|ticket (?:is )?blocking (?:us|this|testing)",
        r"(?:بانتظار|ننتظر|متوقف علي|متوقف على) (?:حل )?(?:التذكرة|الفريق|خدمة|المزود|الباك اند|الباكند|الواجهة|ticket)",
    ],
    External => [
        r"third party|external (?:service|vendor|provider)",
        r"vendor|مزود خارجي",
    ],
}

fn normalize(text: &str) -> String {
    static SHORT_AREA: LazyLock<Regex> = LazyLock::new(|| Regex::new(r"\b(?:FE|BE)\b").unwrap());
    let expanded = SHORT_AREA.replace_all(text, |caps: &regex::Captures| {
        if &caps[0] == "FE" {
            "frontend"
        } else {
            "backend"
        }
    });
    let s = expanded
        .nfkc()
        .filter(|c| !is_combining_mark(*c) && *c != 'ـ')
        .map(|c| match c {
            'أ' | 'إ' | 'آ' => 'ا',
            c if c.is_alphanumeric() => c.to_ascii_lowercase(),
            _ => ' ',
        })
        .collect::<String>();
    s.split_whitespace().collect::<Vec<_>>().join(" ")
}

fn statement(raw: &str, out: &mut Evidence) {
    let text = normalize(raw);
    if text.is_empty() {
        return;
    }
    let matches = PATTERNS.matches(&text);
    let has = |hint: Hint| matches.matched(hint as usize);
    if has(Hint::Unrelated) || has(Hint::ClosedQuestion) {
        return;
    }
    let question = raw.contains(['?', '؟']);
    let request = question || has(Hint::Request);
    out.follow_up |= has(Hint::FollowUp);
    out.mentions_pending |= has(Hint::Pending);
    out.retrospective |= has(Hint::Retrospective);
    if has(Hint::Accidental)
        && (has(Hint::Pending)
            || text.split_whitespace().any(|word| word == "moved")
            || text.contains("accidental move"))
        && !question
        && !has(Hint::Negated)
        && !has(Hint::Uncertain)
    {
        out.signals.insert(Correction);
        return;
    }
    if has(Hint::NoFrontend) && !question {
        out.denied.insert(Area::Frontend);
    }
    if has(Hint::NoBackend) && !question {
        out.denied.insert(Area::Backend);
    }
    if has(Hint::Dispute) && !question {
        out.signals.insert(Disputed);
    }
    let dependency = has(Hint::Delay) && !has(Hint::Negated) && !question && !has(Hint::Uncertain);
    let decision = has(Hint::Decision)
        || (request && has(Hint::Requirement) && !has(Hint::Access))
        || ((has(Hint::Choice)
            || (question && text.starts_with("should ") && text.contains(" be ")))
            && !has(Hint::Testing));
    let clarification = has(Hint::Clarify) || (request && has(Hint::Testing));

    if has(Hint::Resolved) && !dependency && !has(Hint::Failure) && !decision {
        out.signals.insert(Resolution);
        return;
    }
    if has(Hint::Positive) && !has(Hint::Failure) && !decision && !dependency {
        return;
    }
    if !has(Hint::Negated) {
        // Requests for actual access or data differ from questions about how to test.
        let direct_request = text.starts_with("can you ")
            || text.starts_with("could you ")
            || text.starts_with("please ")
            || text.starts_with("هل يمكنك ");
        let asserted = !has(Hint::Uncertain) && (!question || direct_request);
        let access = asserted && has(Hint::Access);
        let data = asserted && has(Hint::TestData);
        let environment = asserted && has(Hint::Environment);
        let deployment = asserted && !question && has(Hint::Deployment);
        let obstacle = access || data || environment || deployment;
        for (present, signal) in [
            (access, AccessRequired),
            (data, TestDataRequired),
            (environment, EnvironmentUnavailable),
            (deployment, AwaitingDeployment),
        ] {
            if present {
                out.signals.insert(signal);
            }
        }
        if asserted
            && !question
            && !decision
            && !clarification
            && !obstacle
            && (has(Hint::Blocker)
                || (dependency
                    && (has(Hint::Backend) || has(Hint::Frontend) || has(Hint::External))))
        {
            out.signals.insert(Blocker);
        }
        if decision {
            out.signals.insert(Decision);
        } else if clarification && !obstacle {
            out.signals.insert(Clarification);
        }
        if dependency && !decision && !clarification && !out.has(Blocker) {
            out.signals.insert(Dependency);
        }
        if environment {
            out.signals.insert(Context(Area::TestEnvironment));
        } else if dependency && has(Hint::External) {
            out.signals.insert(Context(Area::External));
        } else {
            for (area, topic, cause) in [
                (Area::Backend, Hint::Backend, Hint::BackendCause),
                (Area::Frontend, Hint::Frontend, Hint::FrontendCause),
            ] {
                if !out.denied.contains(&area)
                    && ((dependency && has(topic))
                        || (has(cause)
                            && !clarification
                            && !decision
                            && !question
                            && !has(Hint::Uncertain)))
                {
                    out.signals.insert(Context(area));
                }
            }
        }
        // A failed attempt caused by missing prerequisites is not a product defect.
        if access || data || environment || (deployment && !has(Hint::Failure)) {
            return;
        }
    }
    if has(Hint::Negated) || has(Hint::Dispute) || has(Hint::Environment) || has(Hint::Uncertain) {
        return;
    }

    let expected = has(Hint::Expected) || text.starts_with("expected ");
    let actual = has(Hint::Actual)
        || text.starts_with("actual ")
        || raw.to_ascii_lowercase().contains("actual:");
    if expected && !request {
        out.expected = result_value(&text, "expected", "actual");
        out.signals.insert(Expected);
    }
    if actual && !request {
        out.actual = result_value(&text, "actual", "expected");
        out.signals.insert(Actual);
    }
    let failure = has(Hint::Failure) && !has(Hint::NoFrontend) && !has(Hint::NoBackend);
    out.list_of_failures = has(Hint::ReportHeading) && raw.contains(':') && !question;
    if failure && !question {
        out.signals.insert(Failure);
    } else if !decision
        && !clarification
        && !dependency
        && !out.has(Blocker)
        && !expected
        && !actual
        && (request || has(Hint::Outcome))
        && let Some(signal) = semantic::infer(&text, request)
    {
        out.signals.insert(signal);
        out.signals.insert(Similarity);
    }
}

// Compare normalized labeled results, including pairs split across replies.
fn result_value(text: &str, label: &str, other: &str) -> Option<String> {
    let (_, value) = text.split_once(label)?;
    let value = value.split(other).next()?.trim();
    let value = ["result ", "output ", "behavior ", "behaviour "]
        .iter()
        .find_map(|prefix| value.strip_prefix(prefix))
        .unwrap_or(value);
    (!value.is_empty()).then(|| value.to_owned())
}

fn blocker_area(link: &Link) -> Option<Area> {
    let title = normalize(&link.title);
    let matched = PATTERNS.matches(&title);
    let backend = matched.matched(Hint::Backend as usize) || title.starts_with("be ");
    let frontend = matched.matched(Hint::Frontend as usize) || title.starts_with("fe ");
    match (backend, frontend) {
        (true, false) => Some(Area::Backend),
        (false, true) => Some(Area::Frontend),
        _ => None,
    }
}

fn authored_lines(text: &str) -> impl Iterator<Item = &str> {
    let mut code = false;
    text.lines().map(str::trim).filter(move |line| {
        if line.starts_with("```") {
            code = !code;
            return false;
        }
        !code && !line.starts_with('>') && !line.is_empty()
    })
}

pub(super) fn asks_question(text: &str) -> bool {
    authored_lines(text).any(|line| {
        if line.contains(['?', '؟']) {
            return true;
        }
        let hints = PATTERNS.matches(&normalize(line));
        hints.matched(Hint::Clarify as usize) || hints.matched(Hint::Choice as usize)
    })
}

// A reply alone can be an acknowledgement or a second question. Look for
// an explicit answer in the author's own statements, outside quotes and code.
pub(super) fn answers_question(text: &str) -> bool {
    static ANSWER: LazyLock<RegexSet> = LazyLock::new(|| {
        RegexSet::new([
            r"\b(?:this|that|it) is (?:the )?(?:intended|expected) behaviou?r\b",
            r"\b(?:(?:works?|working) as (?:intended|designed)|(?:this|that) is by design)\b",
            r"\b(?:(?:this|that) answers (?:the|your) question|the answer is)\b",
            r"\b(?:i|we|product|the product owner) (?:have |has )?(?:confirm|confirmed|decided|approved) (?:that|the|this)\b",
            r"\b(?:yes|no) (?:it|this|we|you|that) (?:is|are|should|must|can|cannot|does|do)\b",
            r"\b(?:هذا (?:هو )?السلوك (?:المطلوب|المتوقع)|الاجابة هي)\b",
        ]).expect("valid answer patterns")
    });
    static UNCERTAIN: LazyLock<Regex> = LazyLock::new(|| {
        Regex::new(r"\b(?:not sure|maybe|possibly|unconfirmed|not confirmed|still waiting|if|whether|cannot confirm|can t confirm|no answer|unanswered|not answered|لم يتم)\b")
            .expect("valid uncertainty pattern")
    });
    authored_lines(text).any(|line| {
        line.split_inclusive(['.', '!', '?', '؟', ';', '؛'])
            .any(|part| {
                let statement = normalize(part);
                !part.ends_with(['?', '؟'])
                    && !UNCERTAIN.is_match(&statement)
                    && ANSWER.is_match(&statement)
            })
    })
}

/// A progress report can occur under any workflow status, independently of
/// whether it also explains a Pending visit. Never infer an actual transition.
pub(crate) fn is_status_update(text: &str) -> bool {
    static UPDATES: LazyLock<RegexSet> = LazyLock::new(|| {
        RegexSet::new([
            r"\b(?:work|implementation|changes|fix|integration|development|testing|verification|review|deployment|task|ticket|frontend|backend|feature|patch|build) (?:is |are |has been |have been |was |were )?(?:already |now |partially |still )?(?:covered|done|complete|completed|implemented|in place|in progress|underway|ready|deployed|merged|finished|blocked|on hold)\b",
            r"\b(?:i|we) (?:have |ve |am |are |m |re )?(?:already |now |currently )?(?:completed|implemented|finished|fixed|deployed|merged|verified|retested|working on|testing|investigating|addressed|blocked by|waiting for)\b",
            r"\b(?:fix|patch|build|change) (?:has |is |was )?(?:shipped|released|live)\b",
            r"^(?:implemented|completed|finished|merged|fixed|resolved|in progress|status update|progress update|work completed)\b",
            r"\b(?:still needs? to be (?:updated|implemented|completed|fixed|tested|deployed)|remaining work|work in progress|ready for (?:qa|testing|retest|review|deployment)|tested locally|no longer reproducible)\b",
            r"\b(?:qa|test|testing|retest|verification|validation|regression)(?: results?| outcome)? (?:has |is |now )?(?:passed|failed|successful|completed|inconclusive|blocked)\b",
            r"\b(?:retested|tested|verified|deployed) (?:on|in|to|against) (?:the )?(?:dev|development|qa|test|testing|uat|staging|production|prod)\b",
            r"\b(?:تم (?:انجاز|تنفيذ|اكمال|تحديث|نشر|اختبار|فحص|اصلاح|حل|اعادة اختبار|اعادة فحص)|جاري (?:العمل|التنفيذ|الاختبار|الفحص)|قيد (?:التنفيذ|الاختبار|المراجعة)|جاهز[ة]? (?:للفحص|للاختبار|للمراجعة)|نتيجة (?:الاختبار|الفحص) (?:ناجح[ة]?|فشل)|لم تعد المشكلة تظهر)\b",
        ]).expect("validated progress report patterns")
    });
    authored_lines(text).any(|line| {
        line.split_inclusive(['.', '!', '?', '؟', ';', '؛'])
            .any(|part| {
                if part.ends_with(['?', '؟']) {
                    return false;
                }
                let statement = normalize(part);
                ![
                    "if ",
                    "when ",
                    "please ",
                    "can you ",
                    "could you ",
                    "is the ",
                    "هل ",
                    "يرجى ",
                ]
                .iter()
                .any(|prefix| statement.starts_with(prefix))
                    && UPDATES.is_match(&statement)
            })
    })
}

pub(super) fn read(text: &str, links: &[Link]) -> Evidence {
    static KEY: LazyLock<Regex> =
        LazyLock::new(|| Regex::new(r"(?i)\b[a-z][a-z0-9_]*-[0-9]+\b").unwrap());
    static URL: LazyLock<Regex> = LazyLock::new(|| Regex::new(r"(?i)https?://[^\s<>]+").unwrap());
    let mut out = Evidence::default();
    // Keep each statement's topic separate. A blocker elsewhere in the same
    // post must not turn an unrelated key or an API project prefix into a cause.
    for line in authored_lines(text) {
        // A Jira smart link can contain several dots and a query string.
        // Keep its issue key in the same sentence without inspecting the URL.
        let line = URL.replace_all(line, |url: &regex::Captures| {
            let address = &url[0];
            let key = KEY.find(address).map_or("link", |m| m.as_str());
            if address.ends_with('.') {
                format!("{key}.")
            } else {
                key.to_owned()
            }
        });
        for sentence in line.split_inclusive(['.', '!', '?', '؟', ';', '؛']) {
            let mut claim = Evidence::default();
            let plain = KEY.replace_all(sentence, "ticket");
            statement(&plain, &mut claim);
            if !claim.signals.is_empty() {
                for key in KEY.find_iter(sentence) {
                    let Some(link) = links
                        .iter()
                        .find(|l| l.key.eq_ignore_ascii_case(key.as_str()))
                    else {
                        continue;
                    };
                    out.keys.insert(link.key.clone());
                    if (claim.has(Dependency) || claim.has(Blocker))
                        && link.relation.to_ascii_lowercase().contains("blocked by")
                        && let Some(area) = blocker_area(link)
                    {
                        claim.signals.insert(Context(area));
                    }
                }
            }
            out.mentions_pending |= claim.mentions_pending;
            out.retrospective |= claim.retrospective;
            out.follow_up |= claim.follow_up;
            out.list_of_failures |= claim.list_of_failures;
            if claim.expected.is_some() {
                out.expected = claim.expected;
            }
            if claim.actual.is_some() {
                out.actual = claim.actual;
            }
            out.signals.extend(claim.signals);
            out.denied.extend(claim.denied);
        }
    }
    if out.mentions_pending && out.list_of_failures && !out.has(Disputed) {
        out.signals.insert(Failure);
    }
    for area in &out.denied {
        out.signals.remove(&Context(*area));
        out.signals.insert(RuledOut(*area));
    }
    out
}
