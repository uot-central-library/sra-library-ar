// Every visitor-facing sentence, in both languages.
export const STRINGS = {
  ar: {
    inside: 'وصلت المدخل. إلى أين في الداخل؟', goneSign: 'هذا الملصق غير موجود في الخريطة الحالية. اختر نقطة البداية.', steps: 'خطوات الطريق', step: (turn, m, to) => `${turn}، ${m} م إلى ${to}`, goTo: to => `توجّه إلى ${to}`, scanSign: 'امسح أقرب ملصق', near: (name, m) => `حددنا موقعك (±${m} م). أقرب نقطة: ${name}.`, atSign: (name, floor) => `أنت عند: ${name}${floor ? `، الطابق ${floor}` : ''}.`, scanHint: 'إذا كنت داخل بناية، امسح أقرب ملصق ليعرف التطبيق مكانك وطابقك.', voice: 'الصوت', metresTo: 'متر إلى', stepFree: 'بدون درج', minutes: n => `حوالي ${n} دقيقة.`,
    saving: 'جارٍ حفظ الدليل على هاتفك...', saved: 'محفوظ على هاتفك: يعمل الإرشاد بدون إنترنت.', unsaved: 'لم يُحفظ للعمل بدون إنترنت على هذا المتصفح.',
    title: 'دليل المكتبة المركزية', org: 'الجامعة التكنولوجية', intro: 'اختر وجهتك، ثم اتبع السهم.', from: 'من أين تبدأ', to: 'إلى أين', start: 'ابدأ', reached: 'وصلت للنقطة',
    facing: 'أنا مقابل الملصق', stop: 'إنهاء', editor: 'محرر الخريطة (للإدارة)', gps: 'موقعي الحالي (GPS، خارج المبنى)',
    privacy: 'صورة الكاميرا وموقعك تبقى على هاتفك ولا تُرسل.',
    straight: 'امشِ للأمام', right: 'انعطف يميناً', left: 'انعطف يساراً', back: 'استدر للخلف', arrived: 'وصلت',
    detail: (m, to, all) => `${m} م إلى: ${to}. المتبقي ${all} م.`,
    wrong: 'الاتجاه خطأ. استدر حتى يشير السهم للأمام.', off: 'ابتعدت عن المسار.', noCompass: 'تتبع الاتجاه غير متاح. اتبع الخريطة.',
    noCam: 'الكاميرا غير متاحة. اتبع الخريطة والنص.', sign: 'قف مقابل ملصق QR واضغط "أنا مقابل الملصق".',
    weak: 'بانتظار إشارة GPS أدق. إذا دخلت البناية، امسح أقرب ملصق.', demo: 'بيانات تجريبية غير مقاسة.', draft: 'مسودة غير منشورة.',
    noRoute: 'لا يوجد مسار مؤكد بين هاتين النقطتين.', far: m => `أنت على بعد ${m} م من أقرب مسار. اذهب إلى باب الجامعة أو اختر نقطة بداية.`, locating: 'جارٍ تحديد موقعك...', noLocation: 'تعذر تحديد موقعك. اختر نقطة البداية.', loadError: 'تعذر تحميل الخريطة.',
  },
  en: {
    inside: 'You are at the entrance. Where to inside?', goneSign: 'This sign is not on the current map. Choose a start point.', steps: 'Route steps', step: (turn, m, to) => `${turn}, ${m} m to ${to}`, goTo: to => `Head to ${to}`, scanSign: 'Scan the nearest sign', near: (name, m) => `Found you (±${m} m). Nearest point: ${name}.`, atSign: (name, floor) => `You are at: ${name}${floor ? `, floor ${floor}` : ''}.`, scanHint: 'Inside a building, scan the nearest sign so the app knows where you are and which floor.', voice: 'Voice', metresTo: 'metres to', stepFree: 'Avoid stairs', minutes: n => `About ${n} min.`,
    saving: 'Saving the guide to your phone...', saved: 'Saved on your phone: guidance works without internet.', unsaved: 'Not saved for offline use in this browser.',
    title: 'Central Library Guide', org: 'University of Technology, Iraq', intro: 'Choose a destination, then follow the arrow.', from: 'Start from', to: 'Go to', start: 'Start', reached: 'I reached it',
    facing: 'I am facing the sign', stop: 'End', editor: 'Map editor (staff)', gps: 'My location (GPS, outdoors)',
    privacy: 'Camera images and location stay on your phone.',
    straight: 'Go straight', right: 'Turn right', left: 'Turn left', back: 'Turn around', arrived: 'You have arrived',
    detail: (m, to, all) => `${m} m to: ${to}. ${all} m left.`,
    wrong: 'Wrong direction. Turn until the arrow points ahead.', off: 'You left the route.', noCompass: 'No direction tracking. Follow the map.',
    noCam: 'Camera unavailable. Follow the map and text.', sign: 'Face a QR sign and press "I am facing the sign".',
    weak: 'Waiting for a better GPS signal. If you are inside, scan the nearest sign.', demo: 'Demo data, not measured.', draft: 'Unpublished draft.',
    noRoute: 'No verified route between these points.', far: m => `You are ${m} m from the nearest path. Go to the university gate or choose a start point.`, locating: 'Finding your location...', noLocation: 'Could not find you. Choose a start point.', loadError: 'Could not load the map.',
  },
};
