
let map, userMarker, currentLat, currentLng;
let activeFilter  = 'hospital';
let placesLoaded  = false;
 
// ══════════════════════════════════════════
//  تحميل Leaflet (مكتبة الخرائط المجانية)
//  بيتحمل بس لما المستخدم يضغط على البحث
// ══════════════════════════════════════════
function loadMapsAPI() {
  if (placesLoaded) return Promise.resolve();
  return new Promise((resolve, reject) => {
    // CSS الخريطة
    const link = document.createElement('link');
    link.rel   = 'stylesheet';
    link.href  = 'https://unpkg.com/leaflet@1.9.4/dist/leaflet.css';
    document.head.appendChild(link);
 
    // JS الخريطة
    const script  = document.createElement('script');
    script.src    = 'https://unpkg.com/leaflet@1.9.4/dist/leaflet.js';
    script.onload = () => { placesLoaded = true; resolve(); };
    script.onerror = reject;
    document.head.appendChild(script);
  });
}
 
// ══════════════════════════════════════════
//  تغيير الفلتر (مستشفى / صيدلية / عيادة)
// ══════════════════════════════════════════
function setFilter(el, type) {
  document.querySelectorAll('.filter-chip').forEach(c => c.classList.remove('active'));
  el.classList.add('active');
  activeFilter = type;
}
 
// ══════════════════════════════════════════
//  تحديث رسالة الحالة
// ══════════════════════════════════════════
function setStatus(msg, color) {
  const el = document.getElementById('gps-status');
  el.textContent  = msg;
  el.style.color  = color || '#6b7280';
}
 
// ══════════════════════════════════════════
//  تحديد الموقع عن طريق GPS
// ══════════════════════════════════════════
function getLocation() {
  if (!navigator.geolocation) {
    setStatus('متصفحك مش بيدعم GPS — استخدم البحث اليدوي', '#dc2626');
    return;
  }
  const btn    = document.getElementById('gps-btn');
  btn.disabled = true;
  btn.innerHTML = '<span>⏳</span> جاري تحديد موقعك...';
  setStatus('بنطلب إذن الموقع...', '#d97706');
 
  navigator.geolocation.getCurrentPosition(
    async (pos) => {
      currentLat = pos.coords.latitude;
      currentLng = pos.coords.longitude;
      setStatus('✅ تم تحديد موقعك! جاري البحث...', '#1a7a4a');
      btn.innerHTML = '<span>📡</span> تم تحديد موقعك';
      await initMapAndSearch(currentLat, currentLng);
    },
    (err) => {
      btn.disabled  = false;
      btn.innerHTML = '<span>📡</span> حاول مرة تانية';
      if (err.code === 1)
        setStatus('❌ رفضت إذن الموقع — استخدم البحث اليدوي', '#dc2626');
      else
        setStatus('❌ مش قادر يحدد موقعك — استخدم البحث اليدوي', '#dc2626');
    },
    { timeout: 10000, maximumAge: 60000 }
  );
}
 
// ══════════════════════════════════════════
//  بحث يدوي باسم المنطقة
//  بيستخدم Nominatim (OpenStreetMap geocoder)
// ══════════════════════════════════════════
async function searchByText() {
  const val = document.getElementById('manualLocation').value.trim();
  if (!val) return;
  setStatus('⏳ جاري البحث عن الموقع...', '#d97706');
 
  try {
    const res  = await fetch(
      `https://nominatim.openstreetmap.org/search?q=${encodeURIComponent(val + ', مصر')}&format=json&limit=1`,
      { headers: { 'Accept-Language': 'ar' } }
    );
    const data = await res.json();
    if (!data.length) {
      setStatus('❌ مش لاقي الموقع ده — جرب اسم تاني', '#dc2626');
      return;
    }
    currentLat = parseFloat(data[0].lat);
    currentLng = parseFloat(data[0].lon);
    const shortName = data[0].display_name.split(',')[0];
    setStatus(`✅ وجدنا "${shortName}" — جاري البحث...`, '#1a7a4a');
    await initMapAndSearch(currentLat, currentLng);
  } catch {
    setStatus('❌ مش قادر يبحث دلوقتي — تحقق من الإنترنت', '#dc2626');
  }
}
 
// ══════════════════════════════════════════
//  تهيئة الخريطة + بدء البحث
// ══════════════════════════════════════════
async function initMapAndSearch(lat, lng) {
  await loadMapsAPI();
 
  // إظهار الخريطة وإخفاء القائمة الثابتة
  document.getElementById('map-container').style.display    = 'block';
  document.getElementById('static-hospitals').style.display = 'none';
 
  // إنشاء الخريطة أو تحديث موقعها
  if (!map) {
    map = L.map('map', { zoomControl: true }).setView([lat, lng], 14);
    L.tileLayer('https://{s}.tile.openstreetmap.org/{z}/{x}/{y}.png', {
      attribution: '© OpenStreetMap',
      maxZoom: 19
    }).addTo(map);
  } else {
    map.setView([lat, lng], 14);
    if (userMarker) map.removeLayer(userMarker);
  }
 
  // علامة موقع المستخدم (نقطة خضرا)
  const userIcon = L.divIcon({
    html: `<div style="
      width:18px; height:18px; background:#1a7a4a;
      border:3px solid white; border-radius:50%;
      box-shadow:0 0 0 4px rgba(26,122,74,0.3);
    "></div>`,
    className: '',
    iconAnchor: [9, 9]
  });
  userMarker = L.marker([lat, lng], { icon: userIcon })
    .addTo(map)
    .bindPopup('<b>📍 موقعك الحالي</b>')
    .openPopup();
 
  await searchNearbyPlaces(lat, lng);
}
 
// ══════════════════════════════════════════
//  البحث في Overpass API (OpenStreetMap)
//  ده بيجيب المستشفيات الحقيقية القريبة
// ══════════════════════════════════════════
async function searchNearbyPlaces(lat, lng) {
  const radius = parseInt(document.getElementById('radius-select').value) || 2000;
  setStatus('🔍 جاري البحث في قاعدة بيانات الخرائط...', '#d97706');
 
  // كل نوع له query مختلف
  const filterMap = {
    hospital:  'amenity~"hospital|clinic"',
    pharmacy:  'amenity="pharmacy"',
    clinic:    'amenity="clinic"',
    emergency: 'amenity="hospital"[emergency="yes"]'
  };
  const overpassFilter = filterMap[activeFilter] || 'amenity~"hospital|clinic"';
 
  const query = `
    [out:json][timeout:20];
    (
      node[${overpassFilter}](around:${radius},${lat},${lng});
      way[${overpassFilter}](around:${radius},${lat},${lng});
    );
    out center tags;
  `;
 
  try {
    const res  = await fetch('https://overpass-api.de/api/interpreter', {
      method: 'POST',
      body: query
    });
    const data = await res.json();
    renderNearbyResults(data.elements, lat, lng);
  } catch {
    setStatus('❌ مش قادر يحمّل البيانات — تحقق من الإنترنت', '#dc2626');
  }
}
 
// ══════════════════════════════════════════
//  إعادة البحث عند تغيير النطاق
// ══════════════════════════════════════════
function reSearch() {
  if (currentLat && currentLng) searchNearbyPlaces(currentLat, currentLng);
}
 
// ══════════════════════════════════════════
//  إعادة الضبط (زرار "بداية")
// ══════════════════════════════════════════
function resetSearch() {
  document.getElementById('map-container').style.display    = 'none';
  document.getElementById('nearby-results').style.display   = 'none';
  document.getElementById('static-hospitals').style.display = 'block';
  const btn     = document.getElementById('gps-btn');
  btn.disabled  = false;
  btn.innerHTML = '<span>📡</span> حدد موقعي تلقائياً';
  setStatus('', '');
  currentLat = null;
  currentLng = null;
  if (map) { map.remove(); map = null; }
  placesLoaded = false;
}
 
// ══════════════════════════════════════════
//  حساب المسافة بين نقطتين (بالمتر)
//  بيستخدم معادلة Haversine
// ══════════════════════════════════════════
function calcDistance(lat1, lng1, lat2, lng2) {
  const R    = 6371000; // نصف قطر الأرض بالمتر
  const dLat = (lat2 - lat1) * Math.PI / 180;
  const dLng = (lng2 - lng1) * Math.PI / 180;
  const a    = Math.sin(dLat/2)**2
    + Math.cos(lat1 * Math.PI/180) * Math.cos(lat2 * Math.PI/180)
    * Math.sin(dLng/2)**2;
  return Math.round(6371000 * 2 * Math.atan2(Math.sqrt(a), Math.sqrt(1-a)));
}
 
function formatDist(m) {
  return m >= 1000 ? (m / 1000).toFixed(1) + ' كم' : m + ' متر';
}
 
// أيقونة حسب النوع
function getPlaceIcon(tags) {
  if (tags.amenity === 'pharmacy') return '💊';
  if (tags.amenity === 'clinic')   return '🩺';
  if (tags.emergency === 'yes')    return '🚨';
  return '🏥';
}
 
// اسم النوع بالعربي
function getTypeLabel(tags) {
  if (tags.amenity === 'pharmacy') return 'صيدلية';
  if (tags.amenity === 'clinic')   return 'عيادة';
  return 'مستشفى';
}
 
// ══════════════════════════════════════════
//  رسم النتائج على الخريطة + الكروت
// ══════════════════════════════════════════
function renderNearbyResults(elements, userLat, userLng) {
  // نحذف الماركرز القديمة (غير ماركر المستخدم)
  if (map) {
    map.eachLayer(layer => {
      if (layer !== userMarker && layer._url === undefined)
        map.removeLayer(layer);
    });
  }
 
  // نحسب الإحداثيات والمسافة لكل عنصر
  const places = elements.map(el => {
    const lat = el.lat || el.center?.lat;
    const lng = el.lon || el.center?.lon;
    if (!lat || !lng) return null;
    return { ...el, _lat: lat, _lng: lng, _dist: calcDistance(userLat, userLng, lat, lng) };
  })
  .filter(Boolean)
  .sort((a, b) => a._dist - b._dist) // ترتيب من الأقرب للأبعد
  .slice(0, 15);                     // أقصى 15 نتيجة
 
  if (!places.length) {
    setStatus('لم نجد مرافق صحية في هذا النطاق — جرّب نطاقاً أوسع', '#d97706');
    document.getElementById('nearby-results').style.display = 'none';
    return;
  }
 
  // إضافة ماركر لكل نتيجة على الخريطة
  places.forEach((p, i) => {
    const icon = L.divIcon({
      html: `<div style="
        background:#1a7a4a; color:white; border-radius:50%;
        width:28px; height:28px; display:flex; align-items:center;
        justify-content:center; font-size:13px; font-weight:700;
        border:2px solid white; box-shadow:0 2px 6px rgba(0,0,0,0.25);
      ">${i + 1}</div>`,
      className: '',
      iconAnchor: [14, 14]
    });
    const name = p.tags?.['name:ar'] || p.tags?.name || 'مرفق صحي';
    L.marker([p._lat, p._lng], { icon })
      .addTo(map)
      .bindPopup(`<b>${name}</b><br><small>${formatDist(p._dist)} منك</small>`);
  });
 
  // نضبط حدود الخريطة تشمل كل النتائج
  const allPoints = [[userLat, userLng], ...places.map(p => [p._lat, p._lng])];
  map.fitBounds(allPoints, { padding: [30, 30] });
 
  // رسم الكروت
  const container = document.getElementById('nearby-cards');
  container.innerHTML = places.map((p, i) => {
    const tags          = p.tags || {};
    const name          = tags['name:ar'] || tags.name || 'مرفق صحي';
    const phone         = tags.phone || tags['contact:phone'] || '';
    const googleMapsUrl = `https://www.google.com/maps?q=${p._lat},${p._lng}`;
    const navUrl        = `https://www.google.com/maps/dir/?api=1&destination=${p._lat},${p._lng}&travelmode=driving`;
    const icon          = getPlaceIcon(tags);
    const typeLabel     = getTypeLabel(tags);
    const isOpen        = tags.opening_hours === '24/7' ? 'open-yes' : 'open-unk';
    const openText      = tags.opening_hours === '24/7' ? 'مفتوح 24 ساعة' : (tags.opening_hours || 'غير محدد');
 
    return `
      <div class="nearby-card">
        <div class="nearby-card-header">
          <div class="nearby-card-icon">${icon}</div>
          <div>
            <div class="nearby-card-name">${i + 1}. ${name}</div>
            <div class="nearby-card-type">${typeLabel}</div>
          </div>
        </div>
        <div class="nearby-card-row">📏 <span>${formatDist(p._dist)} منك</span></div>
        ${tags['addr:street'] ? `<div class="nearby-card-row">📌 <span>${tags['addr:street']}</span></div>` : ''}
        ${tags.opening_hours  ? `<div class="nearby-card-row">🕐 <span class="open-badge ${isOpen}">${openText}</span></div>` : ''}
        ${phone               ? `<div class="nearby-card-row">📞 <a href="tel:${phone}" style="color:#1a7a4a;font-weight:600;">${phone}</a></div>` : ''}
        <div class="nearby-card-actions">
          <a class="nearby-action-btn btn-map" href="${googleMapsUrl}" target="_blank">🗺️ عرض</a>
          <a class="nearby-action-btn btn-nav" href="${navUrl}"        target="_blank">🧭 الاتجاهات</a>
        </div>
      </div>
    `;
  }).join('');
 
  // تحديث عداد النتائج
  const label = { hospital: 'مستشفى', pharmacy: 'صيدلية', clinic: 'عيادة', emergency: 'مستشفى طوارئ' };
  document.getElementById('nearby-count').textContent =
    `وجدنا ${places.length} ${label[activeFilter] || 'مرفق صحي'} قريب منك`;
  document.getElementById('nearby-results').style.display = 'block';
  setStatus('', '');
  document.getElementById('hospitals').scrollIntoView({ behavior: 'smooth' });
}


const diseases = [
  {
    id: 'anemia',
    name: 'فقر الدم (الأنيميا)',
    icon: '🩸',
    iconBg: '#fef2f2', iconColor: '#dc2626',
    desc: 'انخفاض عدد كريات الدم الحمراء أو الهيموجلوبين في الدم.',
    tags: ['شائع جداً', 'قابل للعلاج'],
    tagStyles: ['tag-red','tag-green'],
    symptoms: ['إرهاق وتعب شديد بدون سبب واضح','شحوب لون الجلد والأغشية المخاطية','ضيق تنفس عند المجهود البسيط','دوخة وصداع متكرر','تسارع في ضربات القلب','برودة في الأطراف (اليدين والقدمين)','تشقق زوايا الفم'],
    causes: ['نقص الحديد (الأكثر شيوعاً في مصر)','نقص فيتامين B12 أو حمض الفوليك','الحيض الغزير عند السيدات','أمراض مزمنة كالكلى أو الأمراض الالتهابية','الأنيميا المنجلية (وراثية)'],
    treatment: ['مكملات الحديد الفموية (يتحدد النوع بالتحليل)','تحسين النظام الغذائي: لحوم حمراء، كبدة، سبانخ، عدس','فيتامين C مع الحديد يزيد الامتصاص','في الحالات الشديدة: نقل دم أو حقن حديد'],
    warning: 'لو الأعراض شديدة أو معاك ضيق تنفس وألم في الصدر، روح طوارئ فوراً.'
  },
  {
    id: 'bp',
    name: 'ارتفاع ضغط الدم',
    icon: '💊',
    iconBg: '#eff6ff', iconColor: '#2563eb',
    desc: 'ارتفاع مزمن في ضغط الدم يفوق 140/90 ملم زئبق.',
    tags: ['خطير إذا أُهمل', 'تحكم كامل بالدواء'],
    tagStyles: ['tag-red','tag-teal'],
    symptoms: ['صداع متكرر خاصةً في الصباح','دوخة وزوغان في النظر','طنين في الأذن','نزيف الأنف أحياناً','✋ 80% لا توجد أعراض — لذلك يُسمى القاتل الصامت'],
    causes: ['الوراثة وتقدم العمر','زيادة الوزن والسمنة','الإفراط في الملح','قلة النشاط البدني','التدخين والتوتر النفسي','أمراض الكلى أو الغدة الدرقية'],
    treatment: ['تقليل الملح في الطعام بشكل صارم','ممارسة الرياضة 30 دقيقة يومياً','الدواء: يحدده الطبيب (بيسوبرولول، أمليوديبين...)','قياس الضغط يومياً في البيت','لا تتوقف عن الدواء بدون إذن الطبيب ❌'],
    warning: 'لو الضغط فوق 180/120 روح طوارئ فوراً — ده أزمة ضغط حادة.'
  },
  {
    id: 'diabetes',
    name: 'مرض السكري',
    icon: '🍬',
    iconBg: '#fffbeb', iconColor: '#d97706',
    desc: 'اضطراب في استخدام الجسم للسكر بسبب نقص أو مقاومة الإنسولين.',
    tags: ['النوع الثاني شائع', 'مزمن قابل للتحكم'],
    tagStyles: ['tag-amber','tag-teal'],
    symptoms: ['كثرة التبول خاصةً في الليل','عطش شديد مستمر','إرهاق وضعف عام','بطء التئام الجروح','ضبابية في الرؤية','وخز أو تنميل في القدمين','جوع مستمر رغم الأكل'],
    causes: ['النوع 1: مناعي (الجهاز المناعي يهاجم البنكرياس)','النوع 2: مقاومة الإنسولين (الأشيع في مصر)','العوامل: الوراثة، السمنة، قلة الحركة، النظام الغذائي الغني بالسكر'],
    treatment: ['النوع 2: حمية غذائية ورياضة + ميتفورمين','النوع 1: إنسولين يومي بشكل إلزامي','قياس السكر يومياً في البيت','متابعة دورية كل 3 شهور (HbA1c)','فحص القدمين والعيون دورياً للوقاية من المضاعفات'],
    warning: 'لو حسيت بغيبوبة أو ارتعاش شديد (هيبو جلايسيميا) اشرب عصير سكر فوراً واتصل بالطبيب.'
  },
  {
    id: 'kidney',
    name: 'حصوات الكلى',
    icon: '🔵',
    iconBg: '#ecfdf5', iconColor: '#059669',
    desc: 'تراكم معادن وأملاح تكوّن حصوات صلبة داخل الكلية.',
    tags: ['ألم شديد جداً', 'علاج متاح'],
    tagStyles: ['tag-red','tag-green'],
    symptoms: ['ألم شديد جداً في أسفل الظهر أو الجانب','الألم ينتقل للبطن السفلي والفخذ','غثيان وقيء مع الألم','دم في البول (لون وردي أو بني)','الرغبة المتكررة في التبول','حرقة في التبول أحياناً'],
    causes: ['قلة شرب المياه (الأشيع في مصر)','كثرة أكل البروتين الحيواني والملح','نقص المغنيسيوم أو الليمون في الغذاء','عوامل وراثية','بعض الأدوية'],
    treatment: ['حصوات صغيرة (أقل من 5mm): شرب ماء كتير — بتتنزل لوحدها','مسكنات ألم قوية خلال الأزمة','حصوات كبيرة: ليزر أو موجات صدمة (ESWL)','للوقاية: 2.5–3 لتر ماء يومياً على الأقل'],
    warning: 'لو معاك حمى مع الألم الشديد، ده علامة خطر — روح طوارئ فوراً.'
  },
  {
    id: 'hepatitis',
    name: 'التهاب الكبد C',
    icon: '🟡',
    iconBg: '#fffbeb', iconColor: '#b45309',
    desc: 'عدوى فيروسية تصيب الكبد — مصر سبق وكان عندها أعلى نسبة في العالم.',
    tags: ['خاصية مصرية', 'علاج الشفاء 98%'],
    tagStyles: ['tag-amber','tag-green'],
    symptoms: ['إرهاق مزمن بدون سبب','اصفرار الجلد والعيون (يرقان)','ألم خفيف في يمين البطن','غثيان وفقدان شهية','بول داكن اللون','✋ كثير من المصابين لا تظهر عليهم أعراض'],
    causes: ['إبر غير معقمة (السبب الأكثر شيوعاً تاريخياً في مصر)','نقل دم غير مفحوص قبل 1993','أدوات الحلاقة المشتركة','لا ينتقل بالأكل أو المصافحة أو الهواء'],
    treatment: ['الأدوية الحديثة (مثل سوفالدي): نسبة شفاء 98% في 12 أسبوع','متاحة في مبادرة الحكومة المصرية بأسعار رمزية','الكشف المبكر يمنع تليف الكبد','هل اتعملتلك فحص؟ — ابدأ بـ 1 جنيه في المبادرة'],
    warning: 'لو ما اتعملكش كشف من قبل، ابدأ دلوقتي — المبادرة القومية مجانية ومتاحة في كل المراكز الصحية.'
  },
  {
    id: 'allergy',
    name: 'الحساسية والربو',
    icon: '🤧',
    iconBg: '#f0fdf4', iconColor: '#16a34a',
    desc: 'استجابة مبالغ فيها من الجهاز المناعي ضد مواد عادةً غير ضارة.',
    tags: ['شائع في مصر', 'تحكم جيد بالعلاج'],
    tagStyles: ['tag-green','tag-teal'],
    symptoms: ['عطس متكرر وسيلان الأنف','حكة في العيون والأنف والحلق','طفح جلدي أو أكزيما','ضيق تنفس وصفير (في الربو)','تورم الوجه أو الشفاه (حساسية شديدة)','إسهال أو غثيان (حساسية طعام)'],
    causes: ['حبوب اللقاح والغبار (الأكثر في مصر)','وبر الحيوانات','بعض الأطعمة (مكسرات، مأكولات بحر، بيض)','حشرات وعفونة','تغيرات الطقس خاصةً الربيع'],
    treatment: ['تحديد المسبب وتجنبه قدر الإمكان','مضادات الهستامين (زيرتيك، كلاريتين)','بخاخات الأنف للحساسية الموسمية','بخاخات الربو (مفتوح + واقي)','حقن التحسس لتقليل الحساسية طويل المدى'],
    warning: 'لو حصلك ضيق تنفس شديد فجأة أو تورم في الحلق — ده طوارئ، اتصل 123 فوراً.'
  },
  {
    id: 'thyroid',
    name: 'أمراض الغدة الدرقية',
    icon: '🦋',
    iconBg: '#fdf4ff', iconColor: '#9333ea',
    desc: 'اضطراب في نشاط الغدة الدرقية (فرط أو قصور) يؤثر على كل الجسم.',
    tags: ['شائع عند السيدات', 'تحليل بسيط للكشف'],
    tagStyles: ['tag-teal','tag-green'],
    symptoms: ['قصور الدرقية: إرهاق، زيادة وزن، برود، إمساك','فرط الدرقية: خفقان، فقدان وزن، حرارة، عصبية','تساقط الشعر في الحالتين','اضطراب الدورة الشهرية','تغير في حدة الصوت أو تضخم في الرقبة'],
    causes: ['الالتهاب المناعي (هاشيموتو أو جريفز)','نقص اليود في الغذاء (أقل شيوعاً الآن)','جراحة أو علاج إشعاعي سابق','أدوية معينة','عوامل وراثية'],
    treatment: ['قصور الدرقية: ليفوثيروكسين يومياً (هرمون بديل)','فرط الدرقية: أدوية، يود مشع، أو جراحة','متابعة تحليل TSH كل 6 شهور','متابعة منتظمة مع طبيب باطنة أو غدد صماء'],
    warning: 'خذ الدواء وقت واحد يومياً على معدة فارغة — التوقيت مهم جداً.'
  },
  {
    id: 'disc',
    name: 'ديسك الظهر',
    icon: '🦴',
    iconBg: '#f1f5f9', iconColor: '#475569',
    desc: 'انزلاق أو تمزق في الغضروف بين الفقرات مما يضغط على الأعصاب.',
    tags: ['ألم مزمن', 'علاج بدون جراحة غالباً'],
    tagStyles: ['tag-amber','tag-green'],
    symptoms: ['ألم حاد في أسفل الظهر','الألم ينزل في الرجل (عرق النسا)','تنميل أو وخز في القدم أو الساق','ضعف في عضلات الساق','الألم يزيد عند الجلوس لفترة طويلة','صعوبة في المشي أو الوقوف'],
    causes: ['الجلوس الطويل على الكمبيوتر أو السيارة','رفع أثقال بطريقة غلط','الوزن الزائد','تقدم العمر وتآكل الغضاريف','ضعف عضلات الظهر والبطن'],
    treatment: ['مسكنات ألم ومرخيات عضلات في البداية','علاج طبيعي (فيزيوتيرابيا) — الأهم على المدى الطويل','تمارين تقوية الظهر يومياً','تجنب الجلوس المتواصل — وقف كل ساعة','الجراحة: فقط في حالات ضعف المثانة أو عدم استجابة للعلاج'],
    warning: 'لو حصلك ضعف مفاجئ في الساقين أو فقدان السيطرة على المثانة — طوارئ فوراً.'
  },
  {
    id: 'stomach',
    name: 'القولون العصبي',
    icon: '🫁',
    iconBg: '#ecfdf5', iconColor: '#059669',
    desc: 'اضطراب وظيفي في الأمعاء الغليظة يسبب ألم وتغير في العادات المعوية.',
    tags: ['شائع جداً', 'ليس خطير'],
    tagStyles: ['tag-amber','tag-green'],
    symptoms: ['ألم في البطن يخف بعد التبرز','انتفاخ وغازات','إسهال أو إمساك أو تناوب بينهما','شعور بعدم اكتمال التبرز','الأعراض تزيد بالتوتر والقلق'],
    causes: ['التوتر النفسي والقلق (المسبب الأول)','بعض الأطعمة: قهوة، حليب، فول، بصل','اضطراب في حركة الأمعاء','عدوى معوية سابقة','الهرمونات (يزيد عند السيدات)'],
    treatment: ['تقليل التوتر: تمارين استرخاء ومشي يومي','تجنب الأطعمة المحرضة بالتدريج','ألياف غذائية (خضار، فواكه، نخالة)','أدوية عند الحاجة: مضادات التشنج، مسهلات خفيفة','الدعم النفسي مهم جداً'],
    warning: 'لو عندك دم في البراز، فقدان وزن غير مقصود، أو الأعراض بدأت فوق 50 سنة — اعمل كولونوسكوبي.'
  },
  {
    id: 'schistosomiasis',
    name: 'البلهارسيا',
    icon: '💧',
    iconBg: '#eff6ff', iconColor: '#2563eb',
    desc: 'طفيلي يصيب الجهاز البولي أو الهضمي، كان شائعاً في ريف مصر.',
    tags: ['تراجع كثيراً', 'قابل للعلاج 100%'],
    tagStyles: ['tag-green','tag-teal'],
    symptoms: ['دم في البول (بلهارسيا بولية)','ألم عند التبول','دم في البراز (بلهارسيا معوية)','ألم في البطن وانتفاخ','ضعف وإرهاق عام','تضخم الكبد والطحال في الحالات المزمنة'],
    causes: ['الاستحمام أو الوقوف في مياه الترع والقنوات','الطفيلي يخترق الجلد مباشرة','شائع في ريف مصر والدلتا تاريخياً'],
    treatment: ['البرازيكوانتيل (Praziquantel): دواء واحد يعالج تماماً','متاح مجاناً في وزارة الصحة','تجنب الاستحمام في مياه الترع','الكشف الدوري في مناطق الانتشار'],
    warning: 'الإصابة الطويلة غير المعالجة تسبب تليف الكبد — التشخيص المبكر مهم جداً.'
  }
];

function renderCards(list, containerId) {
  const container = document.getElementById(containerId);
  if (!container) return;
  container.innerHTML = list.map(d => `
    <a class="disease-card" href="#" onclick="openModal('${d.id}'); return false;">
      <div class="card-icon" style="background:${d.iconBg}">${d.icon}</div>
      <div class="card-title">${d.name}</div>
      <div class="card-desc">${d.desc}</div>
      <div class="card-tags">
        ${d.tags.map((t,i) => `<span class="tag ${d.tagStyles[i]}">${t}</span>`).join('')}
      </div>
    </a>
  `).join('');
}

function openModal(id) {
  const d = diseases.find(x => x.id === id);
  if (!d) return;
  document.getElementById('modalIcon').textContent = d.icon;
  document.getElementById('modalTitle').textContent = d.name;
  document.getElementById('modalSub').textContent = d.desc;
  document.getElementById('modalBody').innerHTML = `
    <div class="modal-section">
      <h3>الأعراض الشائعة</h3>
      <ul>${d.symptoms.map(s => `<li>${s}</li>`).join('')}</ul>
    </div>
    <div class="modal-section">
      <h3>الأسباب والعوامل</h3>
      <ul>${d.causes.map(c => `<li>${c}</li>`).join('')}</ul>
    </div>
    <div class="modal-section">
      <h3>العلاج والإدارة</h3>
      <ul>${d.treatment.map(t => `<li>${t}</li>`).join('')}</ul>
    </div>
    <div class="warning-box">
      <span>⚠️</span>
      <p>${d.warning}</p>
    </div>
    <div class="disclaimer">
      📋 <strong>تنبيه:</strong> هذه المعلومات للتوعية فقط. اللي بتقرأه هنا مش بديل عن الطبيب. لو عندك أعراض، اتصل بطبيبك أو روح أقرب وحدة صحية.
    </div>
  `;
  document.getElementById('diseaseModal').classList.add('open');
  document.body.style.overflow = 'hidden';
}

function closeModal(e) {
  if (e.target === document.getElementById('diseaseModal')) closeModalBtn();
}

function closeModalBtn() {
  document.getElementById('diseaseModal').classList.remove('open');
  document.body.style.overflow = '';
}

function doSearch() {
  const query = document.getElementById('searchInput').value.trim().toLowerCase();
  if (!query) return;
  performSearch(query);
}

function quickSearch(term) {
  document.getElementById('searchInput').value = term;
  performSearch(term.toLowerCase());
  document.getElementById('search-results').scrollIntoView({ behavior: 'smooth' });
  return false;
}

function performSearch(query) {
  const results = diseases.filter(d =>
    d.name.includes(query) ||
    d.desc.includes(query) ||
    d.symptoms.some(s => s.includes(query)) ||
    d.tags.some(t => t.includes(query))
  );
  const resultsEl = document.getElementById('search-results');
  document.getElementById('result-count').textContent =
    results.length > 0
      ? `تم العثور على ${results.length} نتيجة لـ "${query}"`
      : `لم يتم العثور على نتائج لـ "${query}" — جرّب كلمة مختلفة`;
  renderCards(results, 'result-cards');
  resultsEl.classList.add('visible');
}

document.getElementById('searchInput').addEventListener('keydown', e => {
  if (e.key === 'Enter') doSearch();
});

document.addEventListener('keydown', e => {
  if (e.key === 'Escape') closeModalBtn();
});

renderCards(diseases, 'all-cards');
