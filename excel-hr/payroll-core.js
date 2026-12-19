/* مسير — نواة التنظيف والحساب و«مدقّق قبل الصرف».
   تعمل في المتصفح وفي Node للاختبار الآلي. لا ترسل أي بيانات لأي مكان. */
(function (root, factory) {
  if (typeof module === "object" && module.exports) module.exports = factory();
  else root.PayrollCore = factory();
})(typeof self !== "undefined" ? self : this, function () {
  "use strict";

  var AR_DIGITS = "٠١٢٣٤٥٦٧٨٩";
  var FA_DIGITS = "۰۱۲۳۴۵۶۷۸۹";

  function toLatinDigits(s) {
    return String(s == null ? "" : s).replace(/[٠-٩۰-۹]/g, function (c) {
      var i = AR_DIGITS.indexOf(c);
      return i >= 0 ? String(i) : String(FA_DIGITS.indexOf(c));
    });
  }

  /* رقم من نص فوضوي: «٥٬٠٠٠ ر.س» / "5,000.50 SAR" / "(200)" سالب محاسبي */
  function parseNumber(raw) {
    if (raw == null) return null;
    var s = toLatinDigits(raw).trim();
    if (!s) return null;
    var neg = false;
    if (/^\(.*\)$/.test(s)) { neg = true; s = s.slice(1, -1); }
    s = s.replace(/ر\.?\s?س|ريال|SAR|SR/gi, "")
         .replace(/[٬,\s_']/g, "")
         .replace(/٫/g, ".")
         .replace(/−/g, "-");
    if (!/^-?\d*\.?\d+$/.test(s)) return null;
    var n = parseFloat(s);
    if (!isFinite(n)) return null;
    return neg ? -n : n;
  }

  /* توحيد جوال سعودي: ‎+966 / 00966 / 966 / 5xxxxxxxx → 05xxxxxxxx */
  function normalizePhone(raw) {
    if (raw == null) return "";
    var s = toLatinDigits(raw).replace(/[\s\-()]/g, "");
    if (!s) return "";
    if (s.indexOf("+966") === 0) s = "0" + s.slice(4);
    else if (s.indexOf("00966") === 0) s = "0" + s.slice(5);
    else if (/^9665\d{8}$/.test(s)) s = "0" + s.slice(3);
    else if (/^5\d{8}$/.test(s)) s = "0" + s;
    return s;
  }
  function validPhone(p) { return /^05\d{8}$/.test(p || ""); }

  /* آيبان سعودي: SA + 22 رقماً، والتحقق الحقيقي بمجموع mod-97 = 1 */
  function normalizeIban(raw) {
    return toLatinDigits(raw == null ? "" : raw).replace(/[\s\-]/g, "").toUpperCase();
  }
  function validIban(iban) {
    if (!/^SA\d{22}$/.test(iban || "")) return false;
    var rearranged = iban.slice(4) + iban.slice(0, 4);
    var rem = 0;
    for (var i = 0; i < rearranged.length; i++) {
      var c = rearranged[i];
      var v = /[0-9]/.test(c) ? c : String(c.charCodeAt(0) - 55);
      for (var j = 0; j < v.length; j++) rem = (rem * 10 + (v.charCodeAt(j) - 48)) % 97;
    }
    return rem === 1;
  }

  /* تطبيع اسم عربي للمقارنة: همزات، ة/ه، ى/ي، تطويل، تشكيل، «عبد ال» */
  function normalizeName(raw) {
    var s = String(raw == null ? "" : raw)
      .replace(/[ً-ٰٟ]/g, "")
      .replace(/ـ/g, "")
      .replace(/[إأآٱ]/g, "ا")
      .replace(/ة/g, "ه")
      .replace(/ى/g, "ي")
      .replace(/ؤ/g, "و")
      .replace(/ئ/g, "ي")
      .replace(/\s+/g, " ")
      .trim();
    s = s.replace(/عبد ال/g, "عبدال").replace(/عبدال /g, "عبدال");
    return s;
  }
  function cleanName(raw) {
    return String(raw == null ? "" : raw).replace(/\s+/g, " ").trim();
  }

  function levenshtein(a, b) {
    var m = a.length, n = b.length;
    if (!m) return n; if (!n) return m;
    var prev = [], cur = [], i, j;
    for (j = 0; j <= n; j++) prev[j] = j;
    for (i = 1; i <= m; i++) {
      cur[0] = i;
      for (j = 1; j <= n; j++) {
        cur[j] = Math.min(prev[j] + 1, cur[j - 1] + 1,
          prev[j - 1] + (a[i - 1] === b[j - 1] ? 0 : 1));
      }
      var t = prev; prev = cur; cur = t;
    }
    return prev[n];
  }
  /* تشابه اسمين بعد التطبيع: 1 = مطابق، ≥0.86 = متشابه يستحق التنبيه */
  function nameSimilarity(a, b) {
    var x = normalizeName(a), y = normalizeName(b);
    if (!x || !y) return 0;
    if (x === y) return 1;
    var ratio = 1 - levenshtein(x, y) / Math.max(x.length, y.length);
    var xt = x.split(" "), yt = y.split(" ");
    var common = xt.filter(function (t) { return yt.indexOf(t) >= 0; }).length;
    var jaccard = common / (xt.length + yt.length - common || 1);
    return Math.max(ratio, jaccard >= 0.75 ? jaccard : 0);
  }

  var HEADERS = {
    name: ["الاسم", "اسم الموظف", "الموظف", "name", "employee"],
    phone: ["الجوال", "رقم الجوال", "الهاتف", "رقم الهاتف", "phone", "mobile"],
    basic: ["الأساسي", "الاساسي", "الراتب الأساسي", "الراتب الاساسي", "الراتب", "basic", "salary"],
    allow: ["البدلات", "بدلات", "allowances", "allowance"],
    ded: ["الخصومات", "خصومات", "deductions", "deduction"],
    absent: ["أيام الغياب", "ايام الغياب", "الغياب", "غياب", "absent", "absence"],
    iban: ["الآيبان", "الايبان", "آيبان", "ايبان", "iban"],
    prevNet: ["صافي الشهر الماضي", "الشهر الماضي", "الصافي السابق", "prev", "previous"]
  };
  var FIELD_ORDER = ["name", "phone", "basic", "allow", "ded", "absent", "iban", "prevNet"];

  function splitLine(line) {
    if (line.indexOf("\t") >= 0) return line.split("\t");
    if (line.indexOf(";") >= 0) return line.split(";");
    if (line.indexOf("؛") >= 0) return line.split("؛");
    return line.split(",");
  }

  function headerMap(cells) {
    var map = {}, found = 0;
    cells.forEach(function (cell, idx) {
      var c = cleanName(toLatinDigits(cell)).toLowerCase();
      FIELD_ORDER.forEach(function (f) {
        if (map[f] == null && HEADERS[f].some(function (h) { return c === h || c.indexOf(h) === 0; })) {
          map[f] = idx; found++;
        }
      });
    });
    return found >= 2 ? map : null;
  }

  /* تحليل لصق فوضوي → موظفون منظّفون + ملاحظات تنظيف */
  function parseInput(text) {
    var lines = String(text || "").split(/\r?\n/).filter(function (l) { return l.trim(); });
    var employees = [], notes = { rowsIn: lines.length, header: false, arabicDigits: 0, phonesFixed: 0, emptyRows: 0 };
    if (!lines.length) return { employees: employees, notes: notes };
    var map = headerMap(splitLine(lines[0]));
    var start = 0;
    if (map) { notes.header = true; start = 1; }
    else { map = {}; FIELD_ORDER.forEach(function (f, i) { map[f] = i; }); }

    for (var i = start; i < lines.length; i++) {
      var cells = splitLine(lines[i]);
      var get = function (f) { return map[f] != null && cells[map[f]] != null ? String(cells[map[f]]).trim() : ""; };
      if (/[٠-٩]/.test(lines[i])) notes.arabicDigits++;
      var name = cleanName(get("name"));
      var rawPhone = get("phone");
      var phone = normalizePhone(rawPhone);
      if (rawPhone && phone !== rawPhone.replace(/[\s\-()]/g, "")) notes.phonesFixed++;
      if (!name && !rawPhone && !get("basic")) { notes.emptyRows++; continue; }
      employees.push({
        id: employees.length + 1,
        name: name,
        phone: phone,
        rawPhone: rawPhone,
        basic: parseNumber(get("basic")),
        allow: parseNumber(get("allow")) || 0,
        ded: parseNumber(get("ded")) || 0,
        absent: parseNumber(get("absent")) || 0,
        iban: normalizeIban(get("iban")),
        prevNet: parseNumber(get("prevNet"))
      });
    }
    return { employees: employees, notes: notes };
  }

  function compute(e) {
    var basic = e.basic || 0;
    var absentDed = Math.round((basic / 30) * (e.absent || 0) * 100) / 100;
    var gross = basic + (e.allow || 0);
    var net = Math.round((gross - (e.ded || 0) - absentDed) * 100) / 100;
    return { gross: gross, absentDed: absentDed, net: net };
  }

  function fmt(n) {
    return "\u200e" + Number(n || 0).toLocaleString("en-US", { minimumFractionDigits: 2, maximumFractionDigits: 2 }) + "\u200e";
  }
  function median(arr) {
    if (!arr.length) return 0;
    var s = arr.slice().sort(function (a, b) { return a - b; });
    var mid = Math.floor(s.length / 2);
    return s.length % 2 ? s[mid] : (s[mid - 1] + s[mid]) / 2;
  }

  /* مدقّق قبل الصرف: كل ملاحظة لها درجة وشرح عربي وسبب وإجراء مقترح.
     severity: critical يوقف الاعتماد، warn يستحق نظرة، info للعلم. */
  function audit(employees, opts) {
    opts = opts || {};
    var daysInMonth = opts.daysInMonth || 30;
    var issues = [];
    function add(sev, code, emp, title, explain) {
      issues.push({ severity: sev, code: code, empId: emp ? emp.id : null,
        empName: emp ? (emp.name || "صف بلا اسم") : "", title: title, explain: explain });
    }
    var basics = employees.map(function (e) { return e.basic; })
      .filter(function (b) { return b != null && b > 0; });
    var med = median(basics);

    employees.forEach(function (e) {
      var c = compute(e);
      if (!e.name) add("critical", "no-name", e, "صف بلا اسم موظف",
        "هذا الصف سيُصرف لشخص مجهول. اكتب الاسم أو احذف الصف قبل الاعتماد.");
      if (e.basic == null) add("critical", "no-basic", e, "الراتب الأساسي مفقود",
        "لا يوجد رقم في خانة الأساسي، فالصافي المحسوب الآن ناقص ولا يصلح للصرف. أدخل الأساسي من عقد الموظف.");
      else if (e.basic === 0) add("critical", "zero-basic", e, "الراتب الأساسي صفر",
        "الأساسي صفر يعني أن الموظف لن يستلم شيئاً تقريباً. إن كان موقوفاً عن العمل وثّق التجاوز، وإلا صحّح الرقم.");
      else if (e.basic < 0) add("critical", "neg-basic", e, "الراتب الأساسي سالب",
        "رقم سالب في الأساسي (" + fmt(e.basic) + ") غالباً خطأ إدخال أو قوس محاسبي. صحّحه قبل الصرف.");
      if (e.allow < 0 || e.ded < 0) add("critical", "neg-value", e, "بدل أو خصم سالب",
        "قيمة سالبة في البدلات أو الخصومات تقلب الحساب. راجع الصف رقماً رقماً.");
      if (e.absent < 0) add("critical", "neg-absent", e, "أيام غياب سالبة",
        "الغياب السالب يضيف مالاً بدل خصمه. صحّح أيام الغياب.");
      else if (e.absent > daysInMonth) add("critical", "absent-over", e,
        "غياب " + e.absent + " يوماً في شهر من " + daysInMonth + " يوماً",
        "أيام الغياب أكبر من أيام الشهر، فخصم الغياب وحده " + fmt(c.absentDed) +
        " ر.س. غالباً الرقم ساعات لا أيام، أو خطأ إدخال.");
      if (e.basic > 0 && c.net < 0) add("critical", "neg-net", e, "الصافي سالب: " + fmt(c.net) + " ر.س",
        "الخصومات وخصم الغياب (" + fmt(e.ded + c.absentDed) + ") تجاوزت المستحق (" +
        fmt(c.gross) + "). لا يُصرف راتب سالب؛ راجع الخصومات أو رحّل الباقي للشهر القادم بتوثيق.");
      if (e.iban && !validIban(e.iban)) add("critical", "iban-invalid", e, "آيبان غير صالح",
        "الآيبان المدخل لا يجتاز فحص المجموع الرقمي (mod-97)، أي أن فيه رقماً خاطئاً أو ناقصاً. " +
        "التحويل إليه سيُرفض من البنك أو يذهب لحساب آخر. انسخه من بطاقة الموظف البنكية كما هو.");
      if (e.phone && !validPhone(e.phone)) add("warn", "phone-invalid", e, "رقم جوال غير مكتمل",
        "الرقم بعد التوحيد «" + e.phone + "» لا يطابق صيغة جوال سعودي (05 ثم 8 أرقام). " +
        "لن تصله رسالة الراتب، وقد يكون الرقم لشخص آخر.");
      if (!e.phone) add("info", "phone-missing", e, "بلا رقم جوال",
        "لا يوجد جوال، فلن تصله إشعارات الراتب. أضفه إن توفر.");
      if (e.basic > 0 && c.gross > 0 && e.ded / c.gross > 0.5 && c.net >= 0)
        add("warn", "ded-heavy", e, "خصومات ثابتة تتجاوز نصف المستحق",
          "الخصومات " + fmt(e.ded) + " ر.س تعادل " + Math.round(e.ded / c.gross * 100) +
          "٪ من مستحقه (" + fmt(c.gross) + "). تأكد أنها سلفة أو جزاء موثّق، لا صفر زائد.");
      if (e.basic > 0 && e.allow > e.basic)
        add("warn", "allow-over-basic", e, "البدلات أكبر من الأساسي",
          "البدلات " + fmt(e.allow) + " ر.س تتجاوز الأساسي " + fmt(e.basic) +
          ". قد يكون صحيحاً لبعض العقود، لكنه أيضاً شكل شائع لتبديل عمودين عند اللصق.");
      if (e.prevNet != null && e.prevNet > 0 && e.basic > 0) {
        var diff = c.net - e.prevNet, pct = diff / e.prevNet * 100;
        if (Math.abs(pct) >= 20 && Math.abs(diff) >= 300)
          add("warn", "net-jump", e,
            "الصافي تغيّر " + (diff > 0 ? "+" : "") + fmt(diff) + " ر.س عن الشهر الماضي",
            "كان صافي الشهر الماضي " + fmt(e.prevNet) + " وأصبح " + fmt(c.net) +
            " (\u200e" + (pct > 0 ? "+" : "") + pct.toFixed(1) + "٪\u200e). قفزة بهذا الحجم تستحق سبباً مكتوباً: " +
            "ترقية، غياب، انتهاء سلفة… فإن لم يوجد سبب فغالباً خطأ إدخال.");
      }
      if (basics.length >= 5 && e.basic > 0 && med > 0 &&
          (e.basic > med * 3 || e.basic < med / 3))
        add("warn", "basic-outlier", e, "أساسي بعيد جداً عن بقية الفريق",
          "أساسيه " + fmt(e.basic) + " ر.س بينما وسيط الفريق " + fmt(med) +
          " ر.س. قد يكون منصباً أعلى فعلاً، وقد يكون صفراً زائداً أو ناقصاً عند الإدخال.");
    });

    /* مقارنات بين الموظفين: تكرار وتشابه عربي وتشارك جوال/آيبان */
    for (var i = 0; i < employees.length; i++) {
      for (var j = i + 1; j < employees.length; j++) {
        var a = employees[i], b = employees[j];
        var sim = nameSimilarity(a.name, b.name);
        var samePhone = a.phone && a.phone === b.phone;
        var sameIban = a.iban && a.iban === b.iban;
        if (sim === 1 && samePhone)
          add("critical", "dup-row", b, "صف مكرر: «" + a.name + "» مرتين",
            "نفس الاسم ونفس الجوال في صفين، فسيُصرف له الراتب مرتين إن اعتمدت المسير كما هو. احذف أحد الصفين.");
        else if (sim === 1)
          add("warn", "same-name", b, "اسمان متطابقان بعد التطبيع: «" + a.name + "» و«" + b.name + "»",
            "الاسمان يصبحان واحداً بعد توحيد الهمزات وة/ه وى/ي، لكن الجوالين مختلفان. " +
            "قد يكونا شخصين فعلاً، وقد يكون موظفاً واحداً أُدخل مرتين بصيغتين. تحقق قبل الصرف.");
        else if (sim >= 0.86)
          add("warn", "similar-name", b, "اسمان متشابهان: «" + a.name + "» و«" + b.name + "»",
            "التشابه " + Math.round(sim * 100) + "٪ بعد تطبيع الحروف العربية. " +
            "هذا النوع من التشابه هو ما يجعل راتباً يُحوَّل لزميل صاحب اسم قريب. قارن الجوال والآيبان.");
        if (sameIban && sim < 1)
          add("critical", "iban-shared", b, "آيبان واحد لموظفين مختلفين",
            "«" + a.name + "» و«" + b.name + "» على نفس الآيبان، فسيصل راتباهما لحساب واحد. " +
            "غالباً نُسخ آيبان أحدهما فوق الآخر. صحّح من البطاقة البنكية لكل منهما.");
        else if (samePhone && sim < 1)
          add("warn", "phone-shared", b, "جوال واحد لموظفين مختلفين",
            "«" + a.name + "» و«" + b.name + "» على نفس الجوال " + a.phone +
            ". إشعارات الراتب والرموز ستصل لشخص واحد منهما.");
      }
    }

    var order = { critical: 0, warn: 1, info: 2 };
    issues.sort(function (x, y) { return order[x.severity] - order[y.severity] || (x.empId || 0) - (y.empId || 0); });
    return {
      issues: issues,
      critical: issues.filter(function (x) { return x.severity === "critical"; }).length,
      warn: issues.filter(function (x) { return x.severity === "warn"; }).length,
      info: issues.filter(function (x) { return x.severity === "info"; }).length
    };
  }

  function totals(employees) {
    var t = { count: employees.length, basic: 0, allow: 0, ded: 0, absentDed: 0, net: 0 };
    employees.forEach(function (e) {
      var c = compute(e);
      t.basic += e.basic || 0; t.allow += e.allow || 0; t.ded += e.ded || 0;
      t.absentDed += c.absentDed; t.net += c.net;
    });
    ["basic", "allow", "ded", "absentDed", "net"].forEach(function (k) {
      t[k] = Math.round(t[k] * 100) / 100;
    });
    return t;
  }

  function csvCell(v) {
    var s = String(v == null ? "" : v);
    return /[",\n]/.test(s) ? '"' + s.replace(/"/g, '""') + '"' : s;
  }
  function toCsv(rows) {
    return "\ufeff" + rows.map(function (r) { return r.map(csvCell).join(","); }).join("\r\n");
  }

  function payrollCsv(employees, monthLabel) {
    var rows = [["مسير رواتب", monthLabel || ""],
      ["#", "الموظف", "الجوال", "الأساسي", "البدلات", "خصومات ثابتة", "أيام غياب", "خصم الغياب", "الصافي المستحق", "الآيبان"]];
    employees.forEach(function (e, i) {
      var c = compute(e);
      rows.push([i + 1, e.name, e.phone, (e.basic || 0).toFixed(2), (e.allow || 0).toFixed(2),
        (e.ded || 0).toFixed(2), e.absent || 0, c.absentDed.toFixed(2), c.net.toFixed(2), e.iban]);
    });
    var t = totals(employees);
    rows.push(["", "الإجمالي", "", t.basic.toFixed(2), t.allow.toFixed(2), t.ded.toFixed(2),
      "", t.absentDed.toFixed(2), t.net.toFixed(2), ""]);
    return toCsv(rows);
  }

  /* مسودة تحويل بنكي: فقط من لديه آيبان صالح وصافٍ موجب، والباقي يُحصى ويُسمّى */
  function bankDraft(employees, monthLabel) {
    var rows = [["اسم المستفيد", "الآيبان", "المبلغ (ر.س)", "الوصف"]];
    var excluded = [];
    employees.forEach(function (e) {
      var c = compute(e);
      if (validIban(e.iban) && c.net > 0)
        rows.push([e.name, e.iban, c.net.toFixed(2), "راتب " + (monthLabel || "")]);
      else excluded.push({ name: e.name || "صف بلا اسم",
        reason: !e.iban ? "لا يوجد آيبان" : !validIban(e.iban) ? "آيبان غير صالح" : "الصافي غير موجب" });
    });
    return { csv: toCsv(rows), included: rows.length - 1, excluded: excluded };
  }

  function auditCsv(result, acknowledged) {
    var rows = [["الدرجة", "الموظف", "الملاحظة", "الشرح", "الحالة"]];
    result.issues.forEach(function (x, i) {
      rows.push([x.severity === "critical" ? "يوقف الصرف" : x.severity === "warn" ? "تنبيه" : "للعلم",
        x.empName, x.title, x.explain,
        acknowledged && acknowledged[i] ? "تم تجاوزه بتوثيق المسؤول" : "مفتوحة"]);
    });
    if (!result.issues.length) rows.push(["—", "—", "لا ملاحظات", "اجتاز المسير فحص مدقّق قبل الصرف", "—"]);
    return toCsv(rows);
  }

  return {
    toLatinDigits: toLatinDigits, parseNumber: parseNumber,
    normalizePhone: normalizePhone, validPhone: validPhone,
    normalizeIban: normalizeIban, validIban: validIban,
    normalizeName: normalizeName, nameSimilarity: nameSimilarity,
    parseInput: parseInput, compute: compute, audit: audit, totals: totals,
    payrollCsv: payrollCsv, bankDraft: bankDraft, auditCsv: auditCsv, fmt: fmt
  };
});
