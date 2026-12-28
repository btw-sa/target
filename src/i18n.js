/* i18n.js — every word on screen, in Arabic and English. */
(function (root) {
  const ar = {
    app: 'التارجت والحوافز', trial: 'نسخة تجربة: البيانات محفوظة على هذا الجهاز فقط، ولا شيء يُرسل لأي خادم.',
    overview: 'الأداء العام', branch: 'الفرع', inputs: 'الإدخال الشهري', settings: 'الإعدادات', calendar: 'التقويم والاستثناءات', statement: 'كشف النقاط', audit: 'سجل التدقيق',
    signin: 'تسجيل الدخول', signinHint: 'نفس الرقم الوظيفي وكلمة المرور المستخدمة في موقع التدريب.', code: 'الرقم الوظيفي أو بريد العمل', password: 'كلمة المرور',
    trialAs: 'في نسخة التجربة اختر الدور:', roleAdmin: 'صلاحية كاملة', roleManager: 'مدير فرع', roleViewer: 'قراءة فقط', enter: 'دخول', signout: 'خروج',
    month: 'الشهر', through: 'البيانات حتى', sales: 'المبيعات', target: 'التارجت', achievement: 'التحقيق', pace: 'الوتيرة', forecast: 'المتوقع للإقفال',
    score: 'التقييم', payout: 'الحافز', status: 'الحالة', total: 'الإجمالي', rank: '#', pool: 'مبلغ الحوافز', payable: 'المستحق صرفه', retained: 'يرجع للشركة',
    eligibleCount: 'فروع فوق 95%', eligible: 'مستحق', below: 'أقل من 95%', closed: 'مغلق', inProgress: 'جاري', final: 'نهائي', cancelled: 'ملغي (مخالفة جسيمة)', noTarget: 'بدون تارجت', notStarted: 'لم يبدأ',
    vsPrev: 'مقابل الشهر السابق', vsLy: 'مقابل السنة الماضية', approx: 'تقريبي حسب الأيام', alerts: 'تنبيهات', noAlerts: 'لا توجد تنبيهات.',
    targetHow: 'كيف انحسب التارجت', lyMonth: 'نفس الشهر السنة الماضية', prevMonth: 'الشهر السابق', blend: 'الأساس', uplift: 'الزيادة', manualTarget: 'تارجت يدوي',
    scoreHow: 'التقييم من 100', line: 'البند', points: 'النقاط', of: 'من', notEntered: 'لم يُدخل',
    kSales: 'المبيعات مقابل التارجت', kMix: 'حصة الحلا والمخبوزات والساندويش', kComplaints: 'الشكاوى', kInspection: 'التفتيش', kMystery: 'المتسوق الخفي', kTraining: 'التدريب', kViolations: 'المخالفات',
    share: 'الحصة', shareTarget: 'تارجت الحصة', complaintRate: 'نسبة الشكاوى', lowest: 'أدنى زيارة',
    pointsSplit: 'توزيع النقاط', role: 'المستفيد', count: 'العدد', each: 'للواحد', sum: 'المجموع', manager: 'مدير الفرع', staff: 'الموظفين', centralKitchen: 'المطبخ المركزي', roastery: 'المحمصة',
    pointValue: 'قيمة النقطة', payoutPct: 'نسبة الصرف', poolCalc: 'المبيعات × 1% × نسبة التقييم', gateMiss: 'لم يصل الفرع 95% من التارجت، فلا يوجد صرف لهذا الشهر.',
    fcTitle: 'التوقع لآخر الشهر', fcLow: 'متشائم', fcExp: 'متوقع', fcHigh: 'متفائل', need95: 'المطلوب يومياً للوصول 95%', need100: 'المطلوب يومياً للوصول 100%', daysLeft: 'أيام متبقية', provisional: 'مؤقت حتى نهاية الشهر وإدخال البيانات', fcNote: 'المتشائم والمتفائل يظهران عند توفر المبيعات اليومية (في النسخة الفعلية).',
    history: 'آخر 13 شهر', actual: 'الفعلي', save: 'حفظ', copy: 'نسخ', access: 'الصلاحيات', accessHint: 'الأشخاص من موقع التدريب. مسؤولو التدريب لهم صلاحية كاملة تلقائياً.', person: 'الشخص', noRole: 'بدون صلاحية', autoAdmin: 'من التدريب', errNetwork: 'لا يوجد اتصال بالخادم.', noAccess: 'ليس لديك صلاحية على التارجت بعد. اطلبها من مدير التشغيل.', mustChange: 'غيّر كلمة المرور المؤقتة من موقع التدريب أولاً.', lastUpdate: 'آخر تحديث من فوديكس', saved: 'تم الحفظ', cancel: 'إلغاء', add: 'إضافة', apply: 'تطبيق', remove: 'إلغاء السجل', reason: 'السبب', reasonNeeded: 'اكتب السبب',
    managers: 'عدد المدراء', staffCount: 'عدد الموظفين', complaints: 'عدد الشكاوى', training: 'إنجاز التدريب %', inspections: 'زيارات التفتيش %', mysteries: 'زيارات المتسوق الخفي %',
    violations: 'المخالفات', vDate: 'التاريخ', vDesc: 'الوصف', vSev: 'الجسامة', vStaff: 'بسبب الموظفين؟', major: 'جسيمة', minor: 'عادية', yes: 'نعم', no: 'لا', voided: 'ملغاة', active: 'فعالة',
    trainingAuto: 'في النسخة الفعلية تُقرأ تلقائياً من موقع التدريب.', locked: 'الشهر مقفل', lock: 'اعتماد وقفل الشهر', unlock: 'فتح الشهر', lockedNote: 'الشهر مقفل: الأرقام محفوظة كلقطة نهائية ولا تتغير.',
    exportCsv: 'تصدير Excel', print: 'طباعة / PDF', branchesTotal: 'إجمالي الفروع', centralTotals: 'المطبخ المركزي والمحمصة (من كل الفروع)',
    sTarget: 'معادلة التارجت', sWeightsLy: 'وزن نفس الشهر السنة الماضية', sWeightsPrev: 'وزن الشهر السابق', sUplift: 'الزيادة فوق الأساس', sBasis: 'أساس المبيعات',
    basisAll: 'كل القنوات (صافي بدون ضريبة)', basisCashier: 'الكاشير فقط: محلي وسفري', sWeights: 'أوزان التقييم', sThresholds: 'حدود الاحتساب', sPayout: 'الصرف والنقاط',
    sGate: 'الحد الأدنى للصرف', thSalesFull: 'المبيعات: كامل عند تحقيق', thSalesHalf: 'المبيعات: نصف عند تحقيق', thCompFull: 'الشكاوى: كامل إذا لم تتجاوز', thCompHalf: 'الشكاوى: نصف إذا لم تتجاوز', thVisitFull: 'الزيارات: كامل من', thVisitHalf: 'الزيارات: نصف من', thTrainMin: 'التدريب: الحد الأدنى', sPool: 'نسبة المبلغ من المبيعات', sRound: 'التقريب (ريال)', sMixUplift: 'زيادة حصة الأقسام (نقطة مئوية)', settingsLog: 'سجل تعديل الإعدادات',
    calType: 'النوع', tClosure: 'إغلاق', tAbnormal: 'شهر غير طبيعي (لا يُستخدم كأساس)', tFactor: 'معامل موسم', tManual: 'تارجت يدوي', fromDay: 'من يوم', toDay: 'إلى يوم', value: 'القيمة',
    suggested: 'مقترح من النظام، يحتاج تأكيد', suggestLow: 'مبيعات أقل بكثير من المعتاد، هل كان الفرع مغلقاً جزءاً من الشهر؟',
    who: 'من', when: 'متى', what: 'ماذا', oldV: 'قبل', newV: 'بعد', lang: 'English', theme: 'الوضع الداكن', dataNote: 'المبيعات من فوديكس: صافي بدون ضريبة.', allBranches: 'كل الفروع'
  };
  const en = {
    app: 'Targets & Incentives', trial: 'Trial copy: data is kept on this device only and nothing is sent to a server.',
    overview: 'Overview', branch: 'Branch', inputs: 'Monthly input', settings: 'Settings', calendar: 'Calendar & exceptions', statement: 'Points statement', audit: 'Audit log',
    signin: 'Sign in', signinHint: 'The same employee code and password as the training site.', code: 'Employee code or work email', password: 'Password',
    trialAs: 'In the trial, pick a role:', roleAdmin: 'Full access', roleManager: 'Branch manager', roleViewer: 'Read only', enter: 'Enter', signout: 'Sign out',
    month: 'Month', through: 'Data through', sales: 'Sales', target: 'Target', achievement: 'Achievement', pace: 'Pace', forecast: 'Forecast close',
    score: 'Score', payout: 'Incentive', status: 'Status', total: 'Total', rank: '#', pool: 'Incentive pool', payable: 'Payable', retained: 'Back to company',
    eligibleCount: 'Branches at 95%+', eligible: 'Qualified', below: 'Below 95%', closed: 'Closed', inProgress: 'In progress', final: 'Final', cancelled: 'Cancelled (major violation)', noTarget: 'No target', notStarted: 'Not started',
    vsPrev: 'vs previous month', vsLy: 'vs last year', approx: 'approximate, by days', alerts: 'Alerts', noAlerts: 'No alerts.',
    targetHow: 'How the target was set', lyMonth: 'Same month last year', prevMonth: 'Previous month', blend: 'Base', uplift: 'Uplift', manualTarget: 'Manual target',
    scoreHow: 'Score out of 100', line: 'Item', points: 'Points', of: 'of', notEntered: 'not entered',
    kSales: 'Sales vs target', kMix: 'Dessert, bakery & sandwich share', kComplaints: 'Complaints', kInspection: 'Inspection', kMystery: 'Mystery shopper', kTraining: 'Training', kViolations: 'Violations',
    share: 'Share', shareTarget: 'Share target', complaintRate: 'Complaint rate', lowest: 'Lowest visit',
    pointsSplit: 'Points split', role: 'Who', count: 'Count', each: 'Each', sum: 'Total', manager: 'Branch manager', staff: 'Staff', centralKitchen: 'Central kitchen', roastery: 'Roastery',
    pointValue: 'Point value', payoutPct: 'Payout %', poolCalc: 'Sales × 1% × score %', gateMiss: 'The branch did not reach 95% of target: no payout this month.',
    fcTitle: 'Month-end forecast', fcLow: 'Pessimistic', fcExp: 'Expected', fcHigh: 'Optimistic', need95: 'Needed per day for 95%', need100: 'Needed per day for 100%', daysLeft: 'Days left', provisional: 'provisional until month end and inputs', fcNote: 'Pessimistic and optimistic appear once daily sales are available (live site).',
    history: 'Last 13 months', actual: 'Actual', save: 'Save', copy: 'Copy', access: 'Access', accessHint: 'People come from the training site. Training administrators have full access automatically.', person: 'Person', noRole: 'No access', autoAdmin: 'from training', errNetwork: 'No connection to the server.', noAccess: 'You have no access to Target yet. Ask the Operations Manager.', mustChange: 'Change your temporary password on the training site first.', lastUpdate: 'Last Foodics update', saved: 'Saved', cancel: 'Cancel', add: 'Add', apply: 'Apply', remove: 'Void record', reason: 'Reason', reasonNeeded: 'Write the reason',
    managers: 'Managers', staffCount: 'Staff count', complaints: 'Complaints', training: 'Training done %', inspections: 'Inspection visits %', mysteries: 'Mystery shopper visits %',
    violations: 'Violations', vDate: 'Date', vDesc: 'Description', vSev: 'Severity', vStaff: 'Staff-caused?', major: 'Major', minor: 'Minor', yes: 'Yes', no: 'No', voided: 'Voided', active: 'Active',
    trainingAuto: 'On the live site this is read from the training site.', locked: 'Month locked', lock: 'Approve and lock month', unlock: 'Unlock month', lockedNote: 'Month locked: numbers are a final snapshot and do not change.',
    exportCsv: 'Export to Excel', print: 'Print / PDF', branchesTotal: 'All branches', centralTotals: 'Central kitchen & roastery (from all branches)',
    sTarget: 'Target formula', sWeightsLy: 'Weight of same month last year', sWeightsPrev: 'Weight of previous month', sUplift: 'Uplift on the base', sBasis: 'Sales basis',
    basisAll: 'All channels (net, before VAT)', basisCashier: 'Cashier only: dine-in and takeaway', sWeights: 'Score weights', sThresholds: 'Thresholds', sPayout: 'Payout & points',
    sGate: 'Minimum to be paid', thSalesFull: 'Sales: full at achievement', thSalesHalf: 'Sales: half at achievement', thCompFull: 'Complaints: full if rate ≤', thCompHalf: 'Complaints: half if rate ≤', thVisitFull: 'Visits: full at ≥', thVisitHalf: 'Visits: half at ≥', thTrainMin: 'Training: minimum', sPool: 'Pool share of sales', sRound: 'Rounding (SAR)', sMixUplift: 'Section-share uplift (points)', settingsLog: 'Settings change log',
    calType: 'Type', tClosure: 'Closure', tAbnormal: 'Abnormal month (not used as a base)', tFactor: 'Season factor', tManual: 'Manual target', fromDay: 'From day', toDay: 'To day', value: 'Value',
    suggested: 'Suggested by the system, needs confirming', suggestLow: 'Sales far below normal. Was the branch closed part of the month?',
    who: 'Who', when: 'When', what: 'What', oldV: 'Before', newV: 'After', lang: 'العربية', theme: 'Dark mode', dataNote: 'Sales from Foodics: net, before VAT.', allBranches: 'All branches'
  };
  const months = {
    ar: ['يناير', 'فبراير', 'مارس', 'أبريل', 'مايو', 'يونيو', 'يوليو', 'أغسطس', 'سبتمبر', 'أكتوبر', 'نوفمبر', 'ديسمبر'],
    en: ['Jan', 'Feb', 'Mar', 'Apr', 'May', 'Jun', 'Jul', 'Aug', 'Sep', 'Oct', 'Nov', 'Dec']
  };
  root.BtwI18n = { ar, en, months };
})(typeof globalThis !== 'undefined' ? globalThis : this);
