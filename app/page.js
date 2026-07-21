"use client";

/*
  Leer — персональный тренажёр испанского (A2–B1), фокус на чтении.
  MVP: локальное хранение + демо-контент на 7 дней.

  =====================================================================
  АРХИТЕКТУРА И ТОЧКИ РАСШИРЕНИЯ (для будущих этапов)
  =====================================================================
  1) ХРАНИЛИЩЕ  ->  функции loadState / saveState ниже.
     Сейчас пишет в localStorage браузера (данные хранятся на этом устройстве).
     Чтобы синхронизировать между устройствами — замени тело этих двух
     функций на вызовы Supabase. Остальной код трогать не надо.

  2) ПЕРЕВОД СЛОВА  ->  translateWord(core).
     Сейчас смотрит в локальный словарь WORDS. Позже здесь можно вызвать
     Claude API (перевод слова в контексте предложения) — сигнатура async
     уже готова.

  3) ГЕНЕРАЦИЯ / ПРОВЕРКА ЗАДАНИЙ  ->  analyzeWriting(), analyzeTranslation(),
     а также массив LESSONS. Позже урок дня можно генерировать Claude API
     с учётом state.mistakes и state.topicScores (адаптивность). Логику
     "новые задания под ошибки" в MVP реализует адаптивный вопрос в шаге
     грамматики + приоритет слабых тем.

  4) АВТОРИЗАЦИЯ  ->  весь стейт лежит в одном объекте под ключом STORAGE_KEY.
     При добавлении auth достаточно сделать ключ вида `state:${userId}`.
  =====================================================================
*/

import { useState, useEffect, useReducer, useMemo } from "react";

/* ------------------------------------------------------------------ */
/* Дизайн-токены                                                       */
/* ------------------------------------------------------------------ */
const C = {
  paper: "#F1F0EB",
  surface: "#FCFBF8",
  card: "#FFFFFF",
  ink: "#1C1E24",
  ink2: "#4A4E58",
  muted: "#8A8D96",
  line: "#E4E2DA",
  line2: "#EDEBE3",
  primary: "#2A3A63",
  primaryDeep: "#1F2C4D",
  primarySoft: "#E6E9F1",
  accent: "#C6871F",
  accentSoft: "#F3E7CC",
  good: "#3F7A6B",
  goodSoft: "#E1EDE9",
  bad: "#AF503C",
  badSoft: "#F3E3DC",
};
const SERIF =
  "'Iowan Old Style','Palatino Linotype',Palatino,'Book Antiqua',Georgia,serif";
const SANS =
  "-apple-system,BlinkMacSystemFont,'Segoe UI',Roboto,'Helvetica Neue',Arial,sans-serif";

/* ------------------------------------------------------------------ */
/* Хранилище (единственная точка, которую меняешь при развитии проекта) */
/* ------------------------------------------------------------------ */
const STORAGE_KEY = "leer_state_v1";

// Прогресс хранится в localStorage — то есть на этом устройстве, в этом
// браузере. Чтобы синхронизировать между телефоном и компьютером, замени
// тело loadState / saveState на вызовы Supabase. Больше ничего менять не нужно.
function loadState() {
  try {
    const raw = localStorage.getItem(STORAGE_KEY);
    return raw ? JSON.parse(raw) : null;
  } catch (e) {
    return null;
  }
}
function saveState(state) {
  try {
    localStorage.setItem(STORAGE_KEY, JSON.stringify(state));
  } catch (e) {
    /* приватный режим браузера и т.п. — просто пропускаем */
  }
}

/* ------------------------------------------------------------------ */
/* Утилиты                                                             */
/* ------------------------------------------------------------------ */
const pad = (n) => String(n).padStart(2, "0");
const dstr = (d) => `${d.getFullYear()}-${pad(d.getMonth() + 1)}-${pad(d.getDate())}`;
const todayStr = () => dstr(new Date());
const yesterdayStr = () => {
  const d = new Date();
  d.setDate(d.getDate() - 1);
  return dstr(d);
};
const stripAccents = (s) => s.normalize("NFD").replace(/[\u0300-\u036f]/g, "");
const norm = (s) =>
  stripAccents(String(s || "").toLowerCase().trim())
    .replace(/[.,!?;:¡¿"'`«»]/g, "")
    .replace(/\s+/g, " ");
const wordCount = (t) => (t.trim() ? t.trim().split(/\s+/).length : 0);
const clamp = (n, a, b) => Math.max(a, Math.min(b, n));

/* ------------------------------------------------------------------ */
/* Словарь для клика по слову (es -> ru). Не исчерпывающий:            */
/* если слова нет, интерфейс предложит добавить свой перевод.          */
/* ------------------------------------------------------------------ */
const WORDS = {
  a: "в, к (предлог)", al: "в (a+el)", "año": "год", "años": "года / лет",
  abrazo: "объятие; «обнимаю»", abuela: "бабушка", abuelo: "дедушка",
  acaba: "заканчивает; только что (acaba de)", acogedora: "уютная",
  agua: "вода", ahora: "сейчас", alegre: "весёлый", algunos: "некоторые",
  alquilar: "снимать, арендовать", alquilaron: "сняли", alrededores: "окрестности",
  amable: "приветливый, любезный", amanecer: "рассвет", amigos: "друзья",
  ambiente: "атмосфера, обстановка", antes: "раньше; перед", "años": "года",
  aprendido: "выучил, усвоил", aquel: "тот", aquí: "здесь", arrepintió: "пожалел(а)",
  artesano: "ремесленный", así: "так; «así que» — поэтому", atardecer: "закат",
  aunque: "хотя", ayudar: "помогать", barrio: "район, квартал", bien: "хорошо",
  buscar: "искать", cada: "каждый", café: "кофе", cajas: "коробки", calle: "улица",
  cama: "кровать", cambió: "изменил(ся)", cambiar: "менять(ся)", camarero: "официант",
  caminaba: "шёл", camino: "дорога, путь", campo: "поле; деревня", cartas: "письма; карты",
  casa: "дом", casaron: "поженились", casarse: "жениться, выходить замуж",
  cerca: "близко; «cerca de» — рядом с", chico: "парень", ciudad: "город",
  cocinar: "готовить", colores: "цвета", comer: "есть", comieron: "ели", como: "как",
  compañeros: "коллеги, товарищи", compra: "покупает", compras: "покупки", con: "с",
  conoce: "знает", conocer: "узнать, познакомиться", conoceré: "узнаю",
  concentrarse: "сосредоточиться", contar: "рассказывать", contarte: "рассказать тебе",
  contenta: "довольна", contento: "довольный", contentos: "довольные",
  contestar: "отвечать", corriente: "проточная", cuaderno: "тетрадь",
  cuando: "когда", culturas: "культуры", de: "из, от (предлог)", del: "из (de+el)",
  decidir: "решать", decidieron: "решили", delante: "впереди", demasiado: "слишком",
  depende: "зависит", desde: "с (о времени)", después: "потом, после",
  despierta: "просыпается", despertarse: "просыпаться", día: "день", días: "дни",
  dice: "говорит", difícil: "трудный", dirección: "направление; адрес",
  domingo: "воскресенье", domingos: "по воскресеньям", dos: "два", ducha: "принимает душ",
  ducharse: "принимать душ", dura: "тяжёлая, трудная", duro: "тяжёлый", durante: "в течение",
  echa: "скучает (echa de menos)", el: "артикль (м.р.)", ella: "она", ellos: "они",
  empezó: "началось", empezar: "начинать(ся)", en: "в, на", encanta: "очень нравится",
  encender: "включать", encontrar: "найти", encuentro: "встреча", entusiasmo: "энтузиазм",
  era: "был(а) (imperfecto)", es: "есть (ser)", escribe: "пишет", escribo: "пишу",
  escribir: "писать", escribía: "писал(а)", eso: "это", espera: "ждёт",
  espero: "надеюсь", está: "находится; есть (состояние)", están: "находятся",
  estar: "быть (состояние, место)", este: "этот", esta: "эта", estudios: "учёба",
  extranjero: "заграница; иностранец", fácil: "лёгкий", favorita: "любимая",
  felicidad: "счастье", fijo: "постоянный", fin: "конец; «fin de semana» — выходные",
  flores: "цветы", fotos: "фотографии", fresas: "клубника", fresca: "свежая",
  frescas: "свежие", fresco: "свежий", fue: "был(о) (indefinido)", fueron: "пошли/поехали",
  fui: "я пошёл/поехал", fuerte: "сильный, крепкий", frutas: "фрукты", gente: "люди",
  gracias: "спасибо", grande: "большой", grupo: "группа", gusta: "нравится",
  gustan: "нравятся", habitación: "комната", hablador: "болтливый, разговорчивый",
  hablan: "говорят", hablaron: "разговаривали", hace: "делает; (о времени) назад",
  hasta: "до", hay: "есть, имеется", hija: "дочь", hijo: "сын", hiciste: "ты сделал(а)",
  hizo: "сделал(а)", horas: "часы", horario: "график", hoy: "сегодня", huele: "пахнет",
  ilusión: "радость; «hacer ilusión» — радовать", interesan: "интересуют", invierno: "зима",
  ir: "идти, ехать", irá: "пойдёт; сложится", joven: "молодой", jóvenes: "молодые",
  juntas: "вместе", juntos: "вместе", juventud: "молодость", jugaba: "играл(а)",
  jugaron: "играли", la: "артикль (ж.р.)", las: "артикли (ж.р. мн.)", leche: "молоко",
  lee: "читает", leer: "читать", leía: "читал(а)", levanta: "встаёт", levantaron: "встали",
  levantarse: "вставать", libertad: "свобода", libro: "книга", lo: "то; его",
  los: "артикли (м.р. мн.)", lluvia: "дождь", llena: "полная", llover: "идти (о дожде)",
  luminoso: "светлый", lugar: "место", madre: "мать", mañana: "утро; завтра",
  mañanas: "по утрам", manzana: "яблоко", marido: "муж", más: "больше, более",
  me: "мне; себя", mejor: "лучше, лучший", mejorar: "улучшать", mensaje: "сообщение",
  mercado: "рынок", metro: "метро", mi: "мой", mientras: "пока, в то время как",
  molesta: "раздражённая; беспокоит", momento: "момент", montañas: "горы",
  montar: "открыть (дело)", mucho: "много", mucha: "много", muchas: "многие",
  muchos: "многие", mudé: "я переехал(а)", mudaron: "переехали", mudarse: "переезжать",
  muy: "очень", nadar: "плавать", negocio: "дело, бизнес", nevera: "холодильник",
  ni: "ни", niño: "ребёнок", no: "не, нет", noticias: "новости", normal: "обычный",
  nos: "нам", nosotros: "мы", nueva: "новая", nuevo: "новый", o: "или",
  observar: "наблюдать", oficina: "офис", opciones: "варианты", ordenador: "компьютер",
  organizado: "организованный", organizarse: "организоваться", orgulloso: "гордый",
  orgullosos: "гордые", padres: "родители", pan: "хлеб", para: "для, чтобы",
  parecía: "казалось", parque: "парк", parte: "часть", pasa: "проходит; проводит",
  pasado: "прошлый", pasar: "заходить; проводить", paseaba: "гулял(а)", pasear: "гулять",
  pasearon: "гуляли", paso: "прохожу", pensado: "думал", pequeña: "маленькая",
  pequeño: "маленький", perfecto: "идеальный", pero: "но", pescado: "рыба (блюдо)",
  piso: "квартира", playa: "пляж", poco: "мало; постепенно (poco a poco)",
  podríamos: "мы могли бы", por: "из-за, по, через (предлог)", porque: "потому что",
  precioso: "прекрасный", prefiere: "предпочитает", preguntó: "спросил(а)",
  prepara: "готовит", preparar: "готовить", preocupado: "обеспокоенный",
  preocupados: "обеспокоены", primavera: "весна", principio: "начало", propio: "собственный",
  pronto: "скоро, рано", pudieron: "смогли", pueblo: "деревня, посёлок",
  puerto: "порт, гавань", puesto: "прилавок, ларёк", que: "что; который", qué: "что / какой",
  quedaron: "остались", quedarse: "оставаться", querida: "дорогая", querido: "дорогой",
  recién: "только что", regala: "дарит", regalar: "дарить", relacionado: "связанный",
  restaurante: "ресторан", ríen: "смеются", río: "река", ruidoso: "шумный",
  sábado: "суббота", sacar: "доставать; «sacar fotos» — фотографировать", sacó: "сделал(а) (фото)",
  saben: "знают", sale: "выходит", salgo: "выхожу", salir: "выходить; уезжать",
  salieron: "вышли; уехали", saldrá: "выйдет; сложится", se: "себя (возвратн.)",
  seguro: "наверняка; надёжный", semana: "неделя", señora: "сеньора, женщина",
  será: "будет", si: "если", siempre: "всегда", simpático: "приятный, милый",
  sin: "без", sobre: "о; над", soledad: "одиночество", solo: "только; один",
  son: "(они) есть (ser)", sonó: "прозвучал; зазвонил", su: "его / её / их", sus: "его / её / их",
  también: "тоже, также", tan: "так, настолько", tarde: "вечер; поздно", tarea: "задача, дело",
  te: "тебе", teléfono: "телефон", televisión: "телевизор", temporada: "сезон",
  temprano: "рано", termina: "заканчивает", terminar: "закончить", tiempo: "время; погода",
  tímida: "застенчивая", tímido: "застенчивый", tiene: "имеет", tienes: "имеешь",
  todo: "весь", toda: "вся", todos: "все", todas: "все", tomate: "помидор",
  tostada: "тост, поджаренный хлеб", trabaja: "работает", trabajaba: "работал(а)",
  trabajar: "работать", trabajo: "работа", tráfico: "пробки, движение",
  tranquila: "спокойная", tranquilo: "спокойный", tú: "ты", tu: "твой", turistas: "туристы",
  un: "артикль (неопр.)", una: "артикль (неопр., ж.р.)", unos: "несколько", unas: "несколько",
  va: "идёт; собирается", van: "идут; собираются", varias: "несколько", varios: "несколько",
  vendedor: "продавец", vendedores: "продавцы", verano: "лето", verduras: "овощи",
  verte: "увидеть тебя", vida: "жизнь", viene: "приходит; следующий (que viene)",
  vienes: "приезжаешь", viernes: "пятница", viajar: "путешествовать", viajaré: "буду путешествовать",
  viajaremos: "будем путешествовать", visitar: "навещать; посещать", visitarme: "навестить меня",
  vio: "увидел(а)", vivía: "жил(а)", volver: "возвращаться", volvieron: "вернулись",
  voz: "голос; «en voz alta» — вслух", vuelva: "вернусь (subjuntivo)", y: "и", ya: "уже",
};

/* ------------------------------------------------------------------ */
/* Контент: 7 дней                                                     */
/* ------------------------------------------------------------------ */
const T_LECT = "Понимание текста";
const T_LEX = "Лексика";

const LESSONS = [
  {
    day: 1,
    title: "Una mañana en la cafetería",
    titleRu: "Утро в кафе",
    topic: "Ser / estar",
    level: "A2",
    paragraphs: [
      {
        es: "Marta se despierta a las siete de la mañana. Antes de ir al trabajo, le gusta pasar por su cafetería favorita. La cafetería está en una calle tranquila, cerca de su casa. No es muy grande, pero es acogedora y siempre huele a café recién hecho.",
        ref: "Марта просыпается в семь утра. Перед тем как идти на работу, она любит заходить в своё любимое кафе. Кафе находится на тихой улице, рядом с её домом. Оно небольшое, но уютное, и там всегда пахнет свежесваренным кофе.",
        hints: [
          "«se despierta» — возвратный глагол «просыпается».",
          "«está» указывает на местоположение, «es» — на свойство (уютное).",
        ],
      },
      {
        es: "El camarero se llama Diego. Es un chico joven, simpático y muy hablador. Cada mañana, Marta pide un café con leche y una tostada con tomate. Mientras espera, lee las noticias en su teléfono o escribe en su cuaderno.",
        ref: "Официанта зовут Диего. Это молодой, приятный и очень разговорчивый парень. Каждое утро Марта заказывает кофе с молоком и тост с помидором. Пока она ждёт, она читает новости в телефоне или пишет в своей тетради.",
        hints: [
          "«se llama» — «его зовут».",
          "«mientras» — «пока / в то время как»; все глаголы в настоящем времени.",
        ],
      },
      {
        es: "Hoy la cafetería está más llena de lo normal. Hay un grupo de turistas que hablan en voz alta y ríen. Marta no está molesta; al contrario, le gusta observar a la gente. Para ella, este momento tranquilo es la mejor parte del día.",
        ref: "Сегодня кафе более полное, чем обычно. Здесь группа туристов, которые громко разговаривают и смеются. Марта не раздражена; напротив, ей нравится наблюдать за людьми. Для неё этот спокойный момент — лучшая часть дня.",
        hints: [
          "«más llena de lo normal» — «полнее, чем обычно».",
          "«al contrario» — «наоборот, напротив».",
        ],
      },
    ],
    vocab: [
      { es: "despertarse", ru: "просыпаться", ex: "Marta se despierta a las siete." },
      { es: "acogedora", ru: "уютная", ex: "La cafetería es pequeña pero acogedora." },
      { es: "recién hecho", ru: "свежеприготовленный", ex: "Huele a café recién hecho." },
      { es: "camarero", ru: "официант", ex: "El camarero se llama Diego." },
      { es: "hablador", ru: "разговорчивый", ex: "Es simpático y muy hablador." },
      { es: "mientras", ru: "пока, в то время как", ex: "Mientras espera, lee las noticias." },
      { es: "lleno / llena", ru: "полный", ex: "Hoy la cafetería está muy llena." },
      { es: "en voz alta", ru: "вслух, громко", ex: "Los turistas hablan en voz alta." },
      { es: "al contrario", ru: "наоборот, напротив", ex: "No está molesta; al contrario." },
    ],
    comprehension: [
      { type: "mcq", q: "¿A qué hora se despierta Marta?", options: ["A las seis", "A las siete", "A las ocho"], answer: "A las siete" },
      { type: "mcq", q: "¿Cómo es la cafetería?", options: ["Grande y ruidosa", "Pequeña y acogedora", "Fría y moderna"], answer: "Pequeña y acogedora" },
      { type: "open", q: "¿Qué pide Marta cada mañana?", model: "Pide un café con leche y una tostada con tomate." },
      { type: "mcq", q: "¿Por qué está más llena hoy?", options: ["Es fin de semana", "Hay un grupo de turistas", "Hace mal tiempo"], answer: "Hay un grupo de turistas" },
    ],
    grammar: {
      topic: "Ser / estar",
      explanation:
        "Ser и estar оба переводятся как «быть», но по-разному. SER — постоянные качества, суть, идентичность: Diego es simpático. ESTAR — местоположение, временное состояние, самочувствие: La cafetería está llena hoy.",
      items: [
        { q: "La cafetería ___ en una calle tranquila.", accepted: ["está"], hint: "местоположение" },
        { q: "Diego ___ un chico simpático.", accepted: ["es"], hint: "качество, суть" },
        { q: "Hoy la cafetería ___ muy llena.", accepted: ["está"], hint: "временное состояние" },
        { q: "El café ___ muy bueno aquí.", accepted: ["es"], hint: "характеристика" },
        { q: "Marta no ___ molesta.", accepted: ["está"], hint: "эмоция / состояние" },
      ],
    },
    writing: {
      prompt:
        "Describe tu cafetería o lugar favorito para desayunar. ¿Cómo es? ¿Qué pides normalmente? (3–4 frases)",
      promptRu: "Опиши своё любимое место для завтрака: какое оно и что ты обычно заказываешь.",
      checklist: [
        "Есть ли глаголы в настоящем времени?",
        "Использовал(а) ли ты ser и estar?",
        "Описал(а) ли ты место (какое оно)?",
      ],
      model:
        "Mi lugar favorito para desayunar es una pequeña panadería cerca de mi casa. Es tranquila y luminosa. Normalmente pido un café con leche y un cruasán. Me gusta leer allí por la mañana.",
    },
  },

  {
    day: 2,
    title: "El mercado del domingo",
    titleRu: "Воскресный рынок",
    topic: "Глаголы типа gustar",
    level: "A2",
    paragraphs: [
      {
        es: "Los domingos por la mañana, a mucha gente le gusta ir al mercado del barrio. Allí puedes encontrar frutas frescas, verduras de temporada, pan artesano y flores de todos los colores. El ambiente es alegre y ruidoso.",
        ref: "По воскресеньям утром многие люди любят ходить на районный рынок. Там можно найти свежие фрукты, сезонные овощи, ремесленный хлеб и цветы всех цветов. Атмосфера весёлая и шумная.",
        hints: ["«a mucha gente le gusta» — «многим людям нравится».", "«de temporada» — «сезонный»."],
      },
      {
        es: "A Elena le encanta comprar en el mercado porque conoce a los vendedores. La señora del puesto de fruta siempre le regala una manzana. «A mi hija le gustan mucho las fresas», dice Elena, y compra dos cajas.",
        ref: "Елене очень нравится покупать на рынке, потому что она знает продавцов. Женщина с фруктового прилавка всегда дарит ей яблоко. «Моей дочери очень нравится клубника», — говорит Елена и покупает две коробки.",
        hints: ["«le encanta» — «ей очень нравится».", "«le regala» — «дарит ей»."],
      },
      {
        es: "A su marido, en cambio, no le interesan las compras. Prefiere quedarse en casa y preparar el almuerzo. A los dos les gusta cocinar juntos los fines de semana, pero cada uno tiene su tarea favorita.",
        ref: "Её мужу, напротив, покупки неинтересны. Он предпочитает оставаться дома и готовить обед. Обоим нравится готовить вместе по выходным, но у каждого своё любимое занятие.",
        hints: ["«no le interesan» — «его не интересуют» (мн. число).", "«en cambio» — «зато, напротив»."],
      },
    ],
    vocab: [
      { es: "mercado", ru: "рынок", ex: "Van al mercado del barrio." },
      { es: "de temporada", ru: "сезонный", ex: "Hay verduras de temporada." },
      { es: "pan artesano", ru: "ремесленный хлеб", ex: "Compra pan artesano." },
      { es: "ambiente", ru: "атмосфера, обстановка", ex: "El ambiente es alegre." },
      { es: "vendedor", ru: "продавец", ex: "Conoce a los vendedores." },
      { es: "puesto", ru: "прилавок, ларёк", ex: "La señora del puesto de fruta." },
      { es: "regalar", ru: "дарить", ex: "Le regala una manzana." },
      { es: "en cambio", ru: "зато, напротив", ex: "A su marido, en cambio, no le interesa." },
      { es: "quedarse", ru: "оставаться", ex: "Prefiere quedarse en casa." },
    ],
    comprehension: [
      { type: "mcq", q: "¿Cuándo va la gente al mercado?", options: ["Los sábados por la noche", "Los domingos por la mañana", "Los lunes"], answer: "Los domingos por la mañana" },
      { type: "open", q: "¿Qué le regala siempre la vendedora a Elena?", model: "Le regala una manzana." },
      { type: "mcq", q: "¿Qué le gusta a la hija de Elena?", options: ["Las manzanas", "Las fresas", "Las flores"], answer: "Las fresas" },
      { type: "mcq", q: "¿Qué prefiere hacer el marido?", options: ["Ir de compras", "Quedarse en casa y cocinar", "Pasear por el mercado"], answer: "Quedarse en casa y cocinar" },
    ],
    grammar: {
      topic: "Глаголы типа gustar",
      explanation:
        "Глаголы типа gustar работают «наоборот»: подлежащее — это то, что нравится. Схема: (A + кому) + me/te/le/nos/os/les + gusta (ед.ч.) / gustan (мн.ч.). A mí me gustan las fresas. С инфинитивом всегда gusta: Me gusta cocinar. Так же ведут себя encantar и interesar.",
      items: [
        { q: "A mí ___ las fresas.", accepted: ["me gustan"], hint: "мн. число предмета" },
        { q: "A Elena ___ el mercado.", accepted: ["le encanta"], hint: "encantar, ед. число" },
        { q: "A mi marido no ___ las compras.", accepted: ["le interesan"], hint: "interesar, мн. число" },
        { q: "¿A ti ___ cocinar?", accepted: ["te gusta"], hint: "инфинитив → gusta" },
        { q: "A nosotros ___ los mercados.", accepted: ["nos gustan"], hint: "нам; мн. число" },
      ],
    },
    writing: {
      prompt:
        "¿Qué te gusta comprar en el mercado o en el supermercado? ¿Qué no te interesa hacer? Usa «me gusta», «me encanta», «no me interesa». (3–4 frases)",
      promptRu: "Что тебе нравится покупать и что тебе неинтересно делать?",
      checklist: [
        "Есть ли выражения me gusta / me encanta / no me interesa?",
        "Согласуется ли глагол с предметом (gusta / gustan)?",
      ],
      model:
        "Me encanta comprar fruta y verdura fresca en el mercado. También me gusta el pan artesano. No me interesa hacer cola, pero vale la pena. Los sábados voy con mi familia.",
    },
  },

  {
    day: 3,
    title: "Trabajar desde casa",
    titleRu: "Работа из дома",
    topic: "Возвратные глаголы",
    level: "A2",
    paragraphs: [
      {
        es: "Desde hace dos años, Pablo trabaja desde casa. Cada mañana se levanta a las ocho, se ducha y se prepara un café antes de encender el ordenador. No tiene que coger el metro ni pasar horas en el tráfico.",
        ref: "Уже два года Пабло работает из дома. Каждое утро он встаёт в восемь, принимает душ и готовит себе кофе, прежде чем включить компьютер. Ему не нужно ехать на метро и часами стоять в пробках.",
        hints: ["«desde hace dos años» — «(уже) два года».", "«se levanta, se ducha» — возвратные глаголы."],
      },
      {
        es: "Al principio le parecía difícil concentrarse. La cama, la televisión y la nevera estaban demasiado cerca. Poco a poco, Pablo se ha organizado mejor: tiene un horario fijo y una habitación solo para trabajar.",
        ref: "Сначала ему было трудно сосредоточиться. Кровать, телевизор и холодильник были слишком близко. Постепенно Пабло лучше организовался: у него постоянный график и отдельная комната только для работы.",
        hints: ["«le parecía difícil» — «ему казалось трудным».", "«poco a poco» — «постепенно»."],
      },
      {
        es: "Lo que más le gusta es la libertad. Puede comer cuando quiere y, si termina pronto, sale a pasear. Lo que menos le gusta es la soledad, porque a veces echa de menos a sus compañeros de oficina.",
        ref: "Больше всего ему нравится свобода. Он может есть, когда хочет, и, если заканчивает рано, выходит прогуляться. Меньше всего ему нравится одиночество, потому что иногда он скучает по коллегам из офиса.",
        hints: ["«lo que más / menos le gusta» — «что нравится больше / меньше всего».", "«echa de menos» — «скучает по»."],
      },
    ],
    vocab: [
      { es: "desde hace", ru: "(уже) в течение", ex: "Desde hace dos años trabaja en casa." },
      { es: "levantarse", ru: "вставать", ex: "Se levanta a las ocho." },
      { es: "ducharse", ru: "принимать душ", ex: "Se ducha por la mañana." },
      { es: "ordenador", ru: "компьютер", ex: "Enciende el ordenador." },
      { es: "coger", ru: "брать; садиться (на транспорт)", ex: "No tiene que coger el metro." },
      { es: "concentrarse", ru: "сосредоточиться", ex: "Le parecía difícil concentrarse." },
      { es: "horario fijo", ru: "постоянный график", ex: "Tiene un horario fijo." },
      { es: "libertad", ru: "свобода", ex: "Lo que más le gusta es la libertad." },
      { es: "echar de menos", ru: "скучать (по кому-то)", ex: "Echa de menos a sus compañeros." },
    ],
    comprehension: [
      { type: "mcq", q: "¿Desde cuándo trabaja Pablo desde casa?", options: ["Desde hace dos meses", "Desde hace dos años", "Desde hace diez años"], answer: "Desde hace dos años" },
      { type: "open", q: "¿Qué hace Pablo antes de encender el ordenador?", model: "Se ducha y se prepara un café." },
      { type: "mcq", q: "¿Qué le costaba al principio?", options: ["Levantarse temprano", "Concentrarse", "Cocinar"], answer: "Concentrarse" },
      { type: "mcq", q: "¿Qué es lo que menos le gusta?", options: ["La libertad", "El horario", "La soledad"], answer: "La soledad" },
    ],
    grammar: {
      topic: "Возвратные глаголы",
      explanation:
        "Возвратные глаголы обозначают действие «на себя». Местоимение меняется по лицу: me, te, se, nos, os, se. Yo me levanto, tú te duchas, él se prepara, nosotros nos organizamos. Инфинитив: levantarse, ducharse.",
      items: [
        { q: "Pablo ___ a las ocho. (levantarse)", accepted: ["se levanta"], hint: "él" },
        { q: "Yo ___ por la mañana. (ducharse)", accepted: ["me ducho"], hint: "yo" },
        { q: "¿A qué hora ___ tú? (despertarse)", accepted: ["te despiertas"], hint: "tú" },
        { q: "Nosotros ___ el desayuno. (prepararse)", accepted: ["nos preparamos"], hint: "nosotros" },
        { q: "Ellos ___ muy bien. (organizarse)", accepted: ["se organizan"], hint: "ellos" },
      ],
    },
    writing: {
      prompt:
        "Describe tu rutina de la mañana. ¿A qué hora te levantas? ¿Qué haces antes de empezar a trabajar o estudiar? Usa verbos reflexivos.",
      promptRu: "Опиши своё утро с возвратными глаголами (me levanto, me ducho…).",
      checklist: [
        "Используешь ли возвратные глаголы (me levanto, me ducho…)?",
        "Есть ли указание времени (a las siete…)?",
      ],
      model:
        "Me levanto a las siete, me ducho y me preparo un té. Antes de empezar a trabajar, leo mis correos. Los lunes me cuesta concentrarme, pero poco a poco me organizo.",
    },
  },

  {
    day: 4,
    title: "Un fin de semana en la costa",
    titleRu: "Выходные на побережье",
    topic: "Pretérito indefinido",
    level: "A2-B1",
    paragraphs: [
      {
        es: "El verano pasado, Laura y sus amigos decidieron pasar un fin de semana en la costa. Alquilaron una casa pequeña cerca de la playa y salieron de la ciudad el viernes por la tarde.",
        ref: "Прошлым летом Лаура и её друзья решили провести выходные на побережье. Они сняли маленький домик рядом с пляжем и выехали из города в пятницу вечером.",
        hints: ["«decidieron, alquilaron, salieron» — прошедшее время (indefinido).", "«el verano pasado» — маркер прошлого."],
      },
      {
        es: "El sábado se levantaron temprano y fueron a nadar. Por la tarde, pasearon por el pueblo y comieron pescado fresco en un restaurante junto al puerto. Laura sacó muchas fotos del atardecer.",
        ref: "В субботу они встали рано и пошли купаться. Днём они гуляли по посёлку и ели свежую рыбу в ресторане у порта. Лаура сделала много фотографий заката.",
        hints: ["«fueron» — «пошли/поехали» (ir).", "«sacó fotos» — «сделала фото»."],
      },
      {
        es: "El domingo el tiempo cambió y empezó a llover. No pudieron ir a la playa, así que se quedaron en casa, jugaron a las cartas y hablaron durante horas. A pesar de la lluvia, todos volvieron muy contentos.",
        ref: "В воскресенье погода изменилась и пошёл дождь. Они не смогли пойти на пляж, поэтому остались дома, играли в карты и разговаривали часами. Несмотря на дождь, все вернулись очень довольными.",
        hints: ["«no pudieron» — «не смогли» (poder).", "«a pesar de» — «несмотря на»."],
      },
    ],
    vocab: [
      { es: "el verano pasado", ru: "прошлым летом", ex: "El verano pasado fueron a la costa." },
      { es: "alquilar", ru: "снимать, арендовать", ex: "Alquilaron una casa pequeña." },
      { es: "nadar", ru: "плавать", ex: "Fueron a nadar." },
      { es: "pescado", ru: "рыба (блюдо)", ex: "Comieron pescado fresco." },
      { es: "puerto", ru: "порт, гавань", ex: "Un restaurante junto al puerto." },
      { es: "sacar fotos", ru: "фотографировать", ex: "Laura sacó muchas fotos." },
      { es: "atardecer", ru: "закат", ex: "Fotos del atardecer." },
      { es: "a pesar de", ru: "несмотря на", ex: "A pesar de la lluvia, volvieron contentos." },
      { es: "volver", ru: "возвращаться", ex: "Todos volvieron muy contentos." },
    ],
    comprehension: [
      { type: "mcq", q: "¿Cuándo fueron a la costa?", options: ["El verano pasado", "El invierno pasado", "La semana que viene"], answer: "El verano pasado" },
      { type: "open", q: "¿Qué comieron el sábado por la tarde?", model: "Comieron pescado fresco." },
      { type: "mcq", q: "¿Por qué no fueron a la playa el domingo?", options: ["Estaban cansados", "Empezó a llover", "No tenían coche"], answer: "Empezó a llover" },
      { type: "mcq", q: "¿Cómo volvieron todos?", options: ["Muy cansados", "Muy contentos", "Un poco tristes"], answer: "Muy contentos" },
    ],
    grammar: {
      topic: "Pretérito indefinido",
      explanation:
        "Pretérito indefinido — завершённые действия в прошлом. Регулярные окончания: -ar → é, aste, ó, amos, asteis, aron; -er/-ir → í, iste, ió, imos, isteis, ieron. Важные неправильные: ir/ser → fui, fuiste, fue…; hacer → hice, hiciste, hizo…",
      items: [
        { q: "El año pasado nosotros ___ a España. (viajar)", accepted: ["viajamos"], hint: "nosotros" },
        { q: "Laura ___ muchas fotos. (sacar)", accepted: ["sacó"], hint: "ella" },
        { q: "Ellos ___ pescado. (comer)", accepted: ["comieron"], hint: "ellos" },
        { q: "Yo ___ a la playa. (ir)", accepted: ["fui"], hint: "неправильный: ir" },
        { q: "¿Qué ___ tú el domingo? (hacer)", accepted: ["hiciste"], hint: "неправильный: hacer" },
      ],
    },
    writing: {
      prompt:
        "Escribe sobre tu último fin de semana o un pequeño viaje. ¿Adónde fuiste? ¿Qué hiciste? Usa el pretérito indefinido (fui, comí, visité…).",
      promptRu: "Расскажи о прошлых выходных в прошедшем времени.",
      checklist: [
        "Используешь ли pretérito indefinido (fui, comí, visité…)?",
        "Есть ли слова-маркеры прошлого (ayer, el fin de semana pasado)?",
      ],
      model:
        "El fin de semana pasado fui a la montaña con unos amigos. Alquilamos una casa y paseamos mucho. El sábado comimos en un restaurante típico. Volvimos cansados pero muy contentos.",
    },
  },

  {
    day: 5,
    title: "La abuela cuenta su juventud",
    titleRu: "Бабушка вспоминает молодость",
    topic: "Pretérito vs imperfecto",
    level: "B1",
    paragraphs: [
      {
        es: "Cuando mi abuela era joven, vivía en un pueblo pequeño en las montañas. No había electricidad ni agua corriente, y la vida era dura pero tranquila. Todas las mañanas se levantaba al amanecer para ayudar en el campo.",
        ref: "Когда моя бабушка была молодой, она жила в маленьком посёлке в горах. Не было ни электричества, ни водопровода, и жизнь была тяжёлой, но спокойной. Каждое утро она вставала на рассвете, чтобы помогать в поле.",
        hints: ["«era, vivía, había» — imperfecto: описание и фон.", "«se levantaba» — привычное действие в прошлом."],
      },
      {
        es: "Un día de invierno, mientras trabajaba, vio a un joven que caminaba por el camino. Era mi abuelo. Él le preguntó por la dirección del río y ella, muy tímida, no supo qué contestar. Aquel encuentro cambió su vida.",
        ref: "Однажды зимой, пока она работала, она увидела молодого человека, который шёл по дороге. Это был мой дедушка. Он спросил у неё дорогу к реке, а она, очень застенчивая, не знала, что ответить. Та встреча изменила её жизнь.",
        hints: ["«mientras trabajaba» (фон) + «vio» (событие) — imperfecto vs indefinido.", "«no supo qué contestar» — «не знала/не сумела, что ответить»."],
      },
      {
        es: "Se casaron dos años después y se mudaron a la ciudad. Mi abuela siempre dice que echa de menos las montañas, pero que nunca se arrepintió de su decisión. «La felicidad», dice, «no depende del lugar».",
        ref: "Они поженились через два года и переехали в город. Моя бабушка всегда говорит, что скучает по горам, но что никогда не пожалела о своём решении. «Счастье, — говорит она, — не зависит от места».",
        hints: ["«se casaron, se mudaron» — indefinido (события).", "«no se arrepintió» — «не пожалела»."],
      },
    ],
    vocab: [
      { es: "juventud", ru: "молодость", ex: "Cuenta su juventud." },
      { es: "pueblo", ru: "деревня, посёлок", ex: "Vivía en un pueblo pequeño." },
      { es: "agua corriente", ru: "водопровод, проточная вода", ex: "No había agua corriente." },
      { es: "amanecer", ru: "рассвет", ex: "Se levantaba al amanecer." },
      { es: "el campo", ru: "поле; деревня", ex: "Ayudaba en el campo." },
      { es: "tímido / tímida", ru: "застенчивый", ex: "Ella, muy tímida, no supo contestar." },
      { es: "encuentro", ru: "встреча", ex: "Aquel encuentro cambió su vida." },
      { es: "mudarse", ru: "переезжать", ex: "Se mudaron a la ciudad." },
      { es: "arrepentirse", ru: "сожалеть, раскаиваться", ex: "Nunca se arrepintió." },
    ],
    comprehension: [
      { type: "mcq", q: "¿Dónde vivía la abuela de joven?", options: ["En una gran ciudad", "En un pueblo en las montañas", "Junto al mar"], answer: "En un pueblo en las montañas" },
      { type: "open", q: "¿A quién vio un día de invierno?", model: "Vio a un joven, que era su abuelo." },
      { type: "mcq", q: "¿Qué hicieron dos años después?", options: ["Se casaron y se mudaron a la ciudad", "Compraron una casa en el pueblo", "Se fueron al extranjero"], answer: "Se casaron y se mudaron a la ciudad" },
      { type: "mcq", q: "Según la abuela, ¿de qué no depende la felicidad?", options: ["Del dinero", "Del lugar", "De la familia"], answer: "Del lugar" },
    ],
    grammar: {
      topic: "Pretérito vs imperfecto",
      explanation:
        "Imperfecto (era, vivía, tenía) — описание, фон, привычные действия «раньше». Indefinido (fue, vivió, tuvo) — конкретные завершённые события. Часто вместе: фон в imperfecto + событие в indefinido: Mientras leía (фон), sonó el teléfono (событие).",
      items: [
        { q: "Cuando ___ niño, jugaba en la calle. (ser)", accepted: ["era"], hint: "фон → imperfecto" },
        { q: "Ayer ___ a llover mientras yo paseaba. (empezar)", accepted: ["empezó"], hint: "событие → indefinido" },
        { q: "Ella leía cuando ___ el teléfono. (sonar)", accepted: ["sonó"], hint: "событие" },
        { q: "El año pasado nosotros ___ Madrid. (visitar)", accepted: ["visitamos"], hint: "завершено" },
        { q: "Antes la gente ___ muchas cartas. (escribir)", accepted: ["escribía"], hint: "привычка в прошлом" },
      ],
    },
    writing: {
      prompt:
        "Describe cómo era tu vida hace diez años y cuenta un momento importante de esa época. Usa el imperfecto para describir y el indefinido para las acciones.",
      promptRu: "Опиши, какой была твоя жизнь 10 лет назад, и один важный момент.",
      checklist: [
        "Используешь ли imperfecto для описания (era, vivía, tenía)?",
        "Есть ли действие в indefinido (conocí, cambió)?",
      ],
      model:
        "Hace diez años yo estudiaba en la universidad y vivía con mis padres. No tenía mucho dinero, pero era feliz. Un día conocí a mi mejor amiga en una clase. Ese encuentro cambió mi vida.",
    },
  },

  {
    day: 6,
    title: "Planes para el futuro",
    titleRu: "Планы на будущее",
    topic: "Будущее время",
    level: "B1",
    paragraphs: [
      {
        es: "Carlos acaba de terminar sus estudios y ahora tiene que decidir qué va a hacer. Ha pensado en varias opciones: buscar trabajo en su ciudad, mudarse al extranjero o montar su propio negocio.",
        ref: "Карлос только что закончил учёбу и теперь должен решить, что он будет делать. Он подумал о нескольких вариантах: искать работу в своём городе, переехать за границу или открыть собственное дело.",
        hints: ["«acaba de terminar» — «только что закончил».", "«qué va a hacer» — «что собирается делать» (ir a + инф.)."],
      },
      {
        es: "«El año que viene viajaré por Latinoamérica», dice con entusiasmo. «Voy a mejorar mi español y conoceré otras culturas. Después, cuando vuelva, buscaré un trabajo relacionado con lo que he aprendido.»",
        ref: "«В следующем году я буду путешествовать по Латинской Америке», — говорит он с энтузиазмом. «Я улучшу свой испанский и узнаю другие культуры. Потом, когда вернусь, найду работу, связанную с тем, чему научился.»",
        hints: ["«viajaré, conoceré, buscaré» — будущее время (futuro).", "«cuando vuelva» — здесь subjuntivo; просто запомни оборот."],
      },
      {
        es: "Sus padres están un poco preocupados, pero también orgullosos. Saben que no será fácil, pero confían en él. «Seguro que le irá bien», piensan. «Es joven y tiene toda la vida por delante.»",
        ref: "Его родители немного обеспокоены, но и горды. Они знают, что будет непросто, но верят в него. «Наверняка у него всё сложится хорошо», — думают они. «Он молод, и у него вся жизнь впереди.»",
        hints: ["«no será fácil» — «будет непросто» (futuro).", "«le irá bien» — «у него сложится хорошо»."],
      },
    ],
    vocab: [
      { es: "acabar de", ru: "только что (сделать)", ex: "Acaba de terminar sus estudios." },
      { es: "extranjero", ru: "заграница; иностранец", ex: "Quiere mudarse al extranjero." },
      { es: "montar un negocio", ru: "открыть своё дело", ex: "Puede montar su propio negocio." },
      { es: "el año que viene", ru: "в следующем году", ex: "El año que viene viajaré." },
      { es: "mejorar", ru: "улучшать", ex: "Voy a mejorar mi español." },
      { es: "relacionado con", ru: "связанный с", ex: "Un trabajo relacionado con eso." },
      { es: "orgulloso", ru: "гордый", ex: "Sus padres están orgullosos." },
      { es: "confiar en", ru: "доверять", ex: "Confían en él." },
      { es: "por delante", ru: "впереди", ex: "Tiene toda la vida por delante." },
    ],
    comprehension: [
      { type: "mcq", q: "¿Qué acaba de hacer Carlos?", options: ["Empezar un trabajo", "Terminar sus estudios", "Mudarse de ciudad"], answer: "Terminar sus estudios" },
      { type: "open", q: "¿Qué va a hacer el año que viene?", model: "Va a viajar por Latinoamérica." },
      { type: "mcq", q: "¿Cómo están sus padres?", options: ["Enfadados", "Preocupados pero orgullosos", "Indiferentes"], answer: "Preocupados pero orgullosos" },
      { type: "mcq", q: "¿Qué piensan los padres sobre su futuro?", options: ["Que le irá bien", "Que va a fracasar", "Que volverá pronto"], answer: "Que le irá bien" },
    ],
    grammar: {
      topic: "Будущее время",
      explanation:
        "Два способа говорить о будущем. 1) Ir a + инфинитив (ближайшие планы): Voy a estudiar. 2) Futuro simple — к инфинитиву добавляем é, ás, á, emos, éis, án: viajaré, viajarás… Неправильные основы: hacer → har-, salir → saldr-, tener → tendr-, venir → vendr-.",
      items: [
        { q: "Mañana ___ español. (ir a + estudiar)", accepted: ["voy a estudiar"], hint: "ближайший план" },
        { q: "El año que viene nosotros ___ a México. (viajar, futuro)", accepted: ["viajaremos"], hint: "-emos" },
        { q: "¿Qué ___ tú después? (hacer, futuro)", accepted: ["harás"], hint: "основа har-" },
        { q: "Ellos ___ trabajo. (ir a + buscar)", accepted: ["van a buscar"], hint: "ellos" },
        { q: "Seguro que todo ___ bien. (salir, futuro)", accepted: ["saldrá"], hint: "основа saldr-" },
      ],
    },
    writing: {
      prompt:
        "¿Qué vas a hacer el próximo año? ¿Qué planes o sueños tienes para el futuro? Usa «voy a…» y el futuro simple.",
      promptRu: "Расскажи о планах на будущий год: voy a… + будущее время.",
      checklist: ["Есть ли «voy a + инфинитив»?", "Используешь ли будущее время (viajaré, buscaré)?"],
      model:
        "El año que viene voy a viajar a España para mejorar mi español. También buscaré un trabajo nuevo. Creo que no será fácil, pero aprenderé mucho. Tengo muchos planes por delante.",
    },
  },

  {
    day: 7,
    title: "Una carta desde otra ciudad",
    titleRu: "Письмо из другого города",
    topic: "Por / para",
    level: "B1",
    paragraphs: [
      {
        es: "Querida Ana: ¿Qué tal estás? Te escribo para contarte cómo me va en mi nueva ciudad. Al final me mudé por el trabajo, y aunque al principio fue difícil, ahora estoy muy contenta.",
        ref: "Дорогая Ана! Как ты? Пишу тебе, чтобы рассказать, как у меня дела в новом городе. В итоге я переехала из-за работы, и хотя сначала было трудно, теперь я очень довольна.",
        hints: ["«para contarte» — «чтобы рассказать» (para = цель).", "«por el trabajo» — «из-за работы» (por = причина)."],
      },
      {
        es: "El piso es pequeño pero luminoso, perfecto para mí. Cada día paso por un parque precioso de camino a la oficina. La gente aquí es muy amable y ya he hecho algunos amigos. Los fines de semana salgo para conocer los alrededores.",
        ref: "Квартира маленькая, но светлая, идеальная для меня. Каждый день я прохожу через прекрасный парк по пути в офис. Люди здесь очень приветливые, и я уже завела нескольких друзей. По выходным я выхожу, чтобы узнать окрестности.",
        hints: ["«paso por el parque» — «прохожу через парк» (por = сквозь).", "«para conocer» — «чтобы узнать» (para = цель)."],
      },
      {
        es: "Gracias por tu último mensaje, me hizo mucha ilusión. Espero verte pronto: ¿por qué no vienes a visitarme en primavera? Podríamos pasar unos días juntas. Un abrazo muy fuerte, Marina.",
        ref: "Спасибо за твоё последнее сообщение, оно меня очень порадовало. Надеюсь скоро тебя увидеть: почему бы тебе не приехать ко мне весной? Мы могли бы провести вместе несколько дней. Крепко обнимаю, Марина.",
        hints: ["«me hizo ilusión» — «меня порадовало».", "«un abrazo» — «обнимаю» (в конце письма)."],
      },
    ],
    vocab: [
      { es: "querida / querido", ru: "дорогая / дорогой", ex: "Querida Ana:" },
      { es: "contar", ru: "рассказывать", ex: "Te escribo para contarte…" },
      { es: "aunque", ru: "хотя", ex: "Aunque al principio fue difícil…" },
      { es: "piso", ru: "квартира", ex: "El piso es pequeño pero luminoso." },
      { es: "de camino a", ru: "по пути в/к", ex: "De camino a la oficina." },
      { es: "amable", ru: "приветливый, любезный", ex: "La gente aquí es muy amable." },
      { es: "los alrededores", ru: "окрестности", ex: "Salgo para conocer los alrededores." },
      { es: "hacer ilusión", ru: "радовать", ex: "Me hizo mucha ilusión." },
      { es: "un abrazo", ru: "объятие; «обнимаю»", ex: "Un abrazo muy fuerte." },
    ],
    comprehension: [
      { type: "mcq", q: "¿Por qué se mudó Marina?", options: ["Por amor", "Por el trabajo", "Por estudios"], answer: "Por el trabajo" },
      { type: "open", q: "¿Cómo es su piso?", model: "Es pequeño pero luminoso." },
      { type: "mcq", q: "¿Qué le propone a Ana?", options: ["Ir juntas de vacaciones", "Visitarla en primavera", "Llamarla por teléfono"], answer: "Visitarla en primavera" },
      { type: "mcq", q: "¿Cómo es la gente de la nueva ciudad?", options: ["Muy amable", "Un poco fría", "Muy ocupada"], answer: "Muy amable" },
    ],
    grammar: {
      topic: "Por / para",
      explanation:
        "PARA — цель, назначение, срок, «для кого»: Es para ti. Estudio para aprender. POR — причина «из-за», движение сквозь/через, обмен, длительность: Gracias por tu ayuda. Paso por el parque. Me mudé por el trabajo.",
      items: [
        { q: "Te escribo ___ contarte las noticias.", accepted: ["para"], hint: "цель" },
        { q: "Me mudé ___ el trabajo.", accepted: ["por"], hint: "причина" },
        { q: "Cada día paso ___ el parque.", accepted: ["por"], hint: "движение сквозь" },
        { q: "Este regalo es ___ ti.", accepted: ["para"], hint: "для кого" },
        { q: "Gracias ___ tu mensaje.", accepted: ["por"], hint: "«спасибо за»" },
      ],
    },
    writing: {
      prompt:
        "Escribe una breve carta o mensaje a un amigo/a contándole algo nuevo en tu vida. Empieza con «Querido/a…» y termina con «Un abrazo». Usa «por» y «para».",
      promptRu: "Напиши короткое письмо другу: начни с «Querido/a…», закончи «Un abrazo».",
      checklist: [
        "Начинается ли письмо с «Querido/a…»?",
        "Заканчивается ли на «Un abrazo»?",
        "Есть ли и por, и para?",
      ],
      model:
        "Querida Lera: Te escribo para contarte una buena noticia. He empezado un proyecto nuevo y estoy muy contenta. Cada día paso por el parque de camino al trabajo. Espero verte pronto. Un abrazo, Marina.",
    },
  },
];

/* Банк адаптивных упражнений по темам (для «новые задания под ошибки») */
const EXTRA_PRACTICE = {
  "Ser / estar": [
    { type: "fill", q: "El libro ___ encima de la mesa.", accepted: ["está"], hint: "место" },
    { type: "fill", q: "Nosotros ___ estudiantes.", accepted: ["somos"], hint: "суть" },
    { type: "fill", q: "¿Cómo ___ tú hoy?", accepted: ["estás"], hint: "самочувствие" },
  ],
  "Глаголы типа gustar": [
    { type: "fill", q: "A ellos ___ el cine. (encantar)", accepted: ["les encanta"], hint: "ед. число" },
    { type: "fill", q: "A mí no ___ las arañas. (gustar)", accepted: ["me gustan"], hint: "мн. число" },
  ],
  "Возвратные глаголы": [
    { type: "fill", q: "Yo ___ a las siete. (despertarse)", accepted: ["me despierto"], hint: "yo" },
    { type: "fill", q: "¿Tú ___ antes de desayunar? (ducharse)", accepted: ["te duchas"], hint: "tú" },
  ],
  "Pretérito indefinido": [
    { type: "fill", q: "Ayer ellos ___ al cine. (ir)", accepted: ["fueron"], hint: "ir" },
    { type: "fill", q: "El lunes yo ___ una carta. (escribir)", accepted: ["escribí"], hint: "yo" },
  ],
  "Pretérito vs imperfecto": [
    { type: "fill", q: "Mientras ___ , nos quedamos en casa. (llover)", accepted: ["llovía"], hint: "фон" },
    { type: "fill", q: "De repente, ___ el timbre. (sonar)", accepted: ["sonó"], hint: "событие" },
  ],
  "Будущее время": [
    { type: "fill", q: "Mañana ellos ___ a casa. (venir, futuro)", accepted: ["vendrán"], hint: "основа vendr-" },
    { type: "fill", q: "¿Qué ___ vosotros? (hacer, futuro)", accepted: ["haréis"], hint: "основа har-" },
  ],
  "Por / para": [
    { type: "fill", q: "Estudio mucho ___ aprobar el examen.", accepted: ["para"], hint: "цель" },
    { type: "fill", q: "Caminamos ___ el bosque.", accepted: ["por"], hint: "сквозь" },
  ],
};

/* ------------------------------------------------------------------ */
/* Сервисы (точки под Claude API)                                      */
/* ------------------------------------------------------------------ */
// TODO(api): позже — перевод в контексте предложения через Claude API.
function translateWord(core) {
  return WORDS[core] || null;
}

function analyzeTranslation(userText, para) {
  const words = wordCount(userText);
  const remarks = [];
  if (words === 0) {
    remarks.push("Напиши свой перевод этого абзаца, затем нажми «Проверить понимание».");
    return { words, remarks, hints: [] };
  }
  const srcLen = para.es.split(/\s+/).length;
  if (words < Math.max(4, Math.round(srcLen * 0.4))) {
    remarks.push("Перевод заметно короче оригинала — проверь, не пропустил(а) ли ты часть предложения.");
  } else {
    remarks.push("Хорошо — по объёму похоже на оригинал.");
  }
  return { words, remarks, hints: para.hints || [] };
}

function analyzeWriting(userText, topic) {
  const words = wordCount(userText);
  if (words === 0)
    return { words, remarks: ["Напиши хотя бы пару предложений — это часть тренировки."], checklist: [] };
  const remarks = [];
  if (words < 12) remarks.push("Коротковато: попробуй развернуть до 3–4 предложений.");
  else if (words > 90) remarks.push("Отличный объём — но короткие фразы тоже хороши, не бойся упрощать.");
  else remarks.push("Хороший объём для этого уровня.");
  const t = " " + userText.toLowerCase() + " ";
  const has = (re) => re.test(t);
  if (topic === "Ser / estar" && !has(/\b(es|est[aá]|estoy|son|soy|eres)\b/))
    remarks.push("Похоже, не хватает форм ser/estar — добавь описание (es… / está…).");
  if (topic === "Глаголы типа gustar" && !has(/gust|encant|interes/))
    remarks.push("Добавь выражения с me gusta / me encanta.");
  if (topic === "Возвратные глаголы" && !has(/\b(me|se|nos|te)\s/))
    remarks.push("Используй возвратные глаголы: me levanto, me ducho…");
  if (topic === "Pretérito indefinido" && !has(/\b(fui|fue|fueron)\b|(é|ó|aste|aron|í|iste|ió|ieron)\b/))
    remarks.push("Проверь формы прошедшего времени (fui, comí, visité…).");
  if (topic === "Pretérito vs imperfecto" && !has(/(aba|ía)\b|\bera\b/))
    remarks.push("Для описания используй imperfecto (era, tenía, vivía).");
  if (topic === "Будущее время" && !has(/voy a|(é|ás|á|emos|án)\b/))
    remarks.push("Добавь будущее: voy a… или -é/-ás (viajaré).");
  if (topic === "Por / para" && (!has(/\bpor\b/) || !has(/\bpara\b/)))
    remarks.push("Постарайся использовать и por, и para.");
  return { words, remarks };
}

/* ------------------------------------------------------------------ */
/* Стейт и reducer                                                     */
/* ------------------------------------------------------------------ */
const initialState = () => ({
  version: 1,
  createdAt: todayStr(),
  currentDay: 1,
  completedDays: [],
  streak: 0,
  lastStudyDate: null,
  studyDates: [],
  savedWords: [],
  mistakes: [],
  topicScores: {},
  writings: [],
});

function reducer(s, a) {
  switch (a.type) {
    case "HYDRATE":
      return { ...initialState(), ...a.payload };
    case "RESET":
      return initialState();
    case "SAVE_WORD": {
      if (s.savedWords.some((w) => w.word === a.word)) return s;
      return {
        ...s,
        savedWords: [
          { word: a.word, translation: a.translation, lessonDay: a.lessonDay, addedAt: Date.now() },
          ...s.savedWords,
        ],
      };
    }
    case "REMOVE_WORD":
      return { ...s, savedWords: s.savedWords.filter((w) => w.word !== a.word) };
    case "LOG_MISTAKE": {
      const i = s.mistakes.findIndex((m) => m.id === a.mistake.id);
      if (i >= 0) {
        const copy = [...s.mistakes];
        copy[i] = { ...copy[i], resolved: false, attempts: copy[i].attempts + 1, userAnswer: a.mistake.userAnswer, date: todayStr() };
        return { ...s, mistakes: copy };
      }
      return { ...s, mistakes: [{ ...a.mistake, resolved: false, attempts: 1, date: todayStr() }, ...s.mistakes] };
    }
    case "RESOLVE_MISTAKE":
      return { ...s, mistakes: s.mistakes.map((m) => (m.id === a.id ? { ...m, resolved: true } : m)) };
    case "ADJUST_TOPIC": {
      const cur = s.topicScores[a.topic] == null ? 50 : s.topicScores[a.topic];
      return { ...s, topicScores: { ...s.topicScores, [a.topic]: clamp(cur + a.delta, 0, 100) } };
    }
    case "SAVE_WRITING": {
      const rest = s.writings.filter((w) => w.lessonDay !== a.lessonDay);
      return { ...s, writings: [{ lessonDay: a.lessonDay, prompt: a.prompt, text: a.text, date: todayStr() }, ...rest] };
    }
    case "COMPLETE_DAY": {
      const day = a.day;
      const t = todayStr();
      const y = yesterdayStr();
      let streak;
      if (s.lastStudyDate === t) streak = s.streak || 1;
      else if (s.lastStudyDate === y) streak = (s.streak || 0) + 1;
      else streak = 1;
      const studyDates = s.studyDates.includes(t) ? s.studyDates : [...s.studyDates, t];
      const completedDays = s.completedDays.includes(day) ? s.completedDays : [...s.completedDays, day];
      return { ...s, streak, lastStudyDate: t, studyDates, completedDays, currentDay: Math.max(s.currentDay, day + 1) };
    }
    default:
      return s;
  }
}

/* ------------------------------------------------------------------ */
/* Иконки                                                              */
/* ------------------------------------------------------------------ */
function Icon({ name, size = 22, color = "currentColor", stroke = 1.8 }) {
  const p = { fill: "none", stroke: color, strokeWidth: stroke, strokeLinecap: "round", strokeLinejoin: "round" };
  const paths = {
    today: <><rect x="3.5" y="4.5" width="17" height="16" rx="2.5" {...p} /><path d="M3.5 9h17M8 3v3M16 3v3" {...p} /><circle cx="12" cy="14" r="2.2" {...p} /></>,
    read: <><path d="M12 6.5C10.5 5 8 4.5 4.5 5v13c3.5-.5 6 0 7.5 1.5C13.5 18 16 17.5 19.5 18V5C16 4.5 13.5 5 12 6.5Z" {...p} /><path d="M12 6.5v13" {...p} /></>,
    dict: <><path d="M6 3.5h11a1.5 1.5 0 0 1 1.5 1.5v15l-4-2.2-4 2.2V5" {...p} /><path d="M6 3.5A1.5 1.5 0 0 0 4.5 5v13.5A1.5 1.5 0 0 0 6 20" {...p} /></>,
    target: <><circle cx="12" cy="12" r="8" {...p} /><circle cx="12" cy="12" r="3.4" {...p} /><circle cx="12" cy="12" r="0.6" fill={color} stroke="none" /></>,
    chart: <><path d="M4 19.5V4M4 19.5H20" {...p} /><rect x="7" y="11" width="3" height="6" rx="1" {...p} /><rect x="12" y="7.5" width="3" height="9.5" rx="1" {...p} /><rect x="17" y="13.5" width="0" height="3.5" rx="1" {...p} /></>,
    check: <path d="M5 12.5l4.5 4.5L19 7" {...p} />,
    x: <path d="M6 6l12 12M18 6L6 18" {...p} />,
    plus: <path d="M12 5v14M5 12h14" {...p} />,
    trash: <><path d="M4.5 7h15M9 7V5.5A1.5 1.5 0 0 1 10.5 4h3A1.5 1.5 0 0 1 15 5.5V7M6.5 7l.8 11a2 2 0 0 0 2 1.9h5.4a2 2 0 0 0 2-1.9L18.5 7" {...p} /></>,
    arrow: <path d="M5 12h13M13 6l6 6-6 6" {...p} />,
    spark: <path d="M12 3l1.9 5.6L19.5 10l-5.1 2.1L12 18l-2.4-5.9L4.5 10l5.6-1.4L12 3Z" {...p} />,
    book2: <><path d="M5 4.5h11.5A1.5 1.5 0 0 1 18 6v13.5H6.5A1.5 1.5 0 0 1 5 18V4.5Z" {...p} /><path d="M8 4.5v15" {...p} /></>,
    pen: <><path d="M15.5 5.5l3 3M4 20l1-4L16 5a1.8 1.8 0 0 1 2.6 0l.4.4a1.8 1.8 0 0 1 0 2.6L8 19l-4 1Z" {...p} /></>,
    sliders: <><path d="M4 7h10M18 7h2M4 12h2M10 12h10M4 17h13M20 17h0M17 17h0" {...p} /><circle cx="15" cy="7" r="1.8" {...p} /><circle cx="8" cy="12" r="1.8" {...p} /><circle cx="18" cy="17" r="1.8" {...p} /></>,
    refresh: <><path d="M20 8a8 8 0 1 0 1 5" {...p} /><path d="M20 4v4h-4" {...p} /></>,
    volume: <><path d="M4 9.5h3l4-3.5v12l-4-3.5H4v-5Z" {...p} /><path d="M15 9a4 4 0 0 1 0 6" {...p} opacity="0.5" /></>,
  };
  return (
    <svg width={size} height={size} viewBox="0 0 24 24" style={{ display: "block" }}>
      {paths[name]}
    </svg>
  );
}

/* ------------------------------------------------------------------ */
/* UI-примитивы                                                        */
/* ------------------------------------------------------------------ */
function Btn({ children, onClick, variant = "primary", disabled, full, size = "md", style }) {
  const sizes = {
    sm: { padding: "7px 12px", fontSize: 13 },
    md: { padding: "11px 16px", fontSize: 14.5 },
    lg: { padding: "14px 18px", fontSize: 15 },
  };
  const variants = {
    primary: { background: C.primary, color: "#fff", boxShadow: "0 1px 2px rgba(31,44,77,.18)" },
    secondary: { background: C.card, color: C.ink, border: `1px solid ${C.line}` },
    ghost: { background: "transparent", color: C.ink2 },
    good: { background: C.good, color: "#fff" },
    subtle: { background: C.primarySoft, color: C.primaryDeep },
    accent: { background: C.accentSoft, color: "#7A5410" },
    danger: { background: C.badSoft, color: C.bad },
  };
  return (
    <button
      onClick={disabled ? undefined : onClick}
      disabled={disabled}
      style={{
        border: "1px solid transparent",
        borderRadius: 13,
        fontWeight: 600,
        fontFamily: SANS,
        letterSpacing: 0.1,
        cursor: disabled ? "not-allowed" : "pointer",
        transition: "transform .08s ease, opacity .15s",
        opacity: disabled ? 0.45 : 1,
        width: full ? "100%" : "auto",
        ...sizes[size],
        ...variants[variant],
        ...style,
      }}
    >
      {children}
    </button>
  );
}

function Card({ children, style, pad = 20 }) {
  return (
    <div
      style={{
        background: C.card,
        border: `1px solid ${C.line}`,
        borderRadius: 20,
        padding: pad,
        boxShadow: "0 1px 3px rgba(28,30,36,.04)",
        ...style,
      }}
    >
      {children}
    </div>
  );
}

function Eyebrow({ children, color = C.accent }) {
  return (
    <div style={{ fontSize: 11.5, fontWeight: 700, letterSpacing: 1.4, textTransform: "uppercase", color }}>
      {children}
    </div>
  );
}

function Field({ value, onChange, placeholder, rows }) {
  const common = {
    width: "100%",
    boxSizing: "border-box",
    background: C.surface,
    border: `1px solid ${C.line}`,
    borderRadius: 12,
    padding: "11px 13px",
    fontSize: 15,
    fontFamily: SERIF,
    color: C.ink,
    outline: "none",
    resize: "vertical",
    lineHeight: 1.5,
  };
  return rows ? (
    <textarea value={value} onChange={(e) => onChange(e.target.value)} placeholder={placeholder} rows={rows} style={common} />
  ) : (
    <input value={value} onChange={(e) => onChange(e.target.value)} placeholder={placeholder} style={common} />
  );
}

/* ------------------------------------------------------------------ */
/* Чтение: слова + перевод + сохранение + перевод абзаца               */
/* ------------------------------------------------------------------ */
function coreOf(token) {
  return stripAccents(token.toLowerCase()).replace(/^[^a-zñ]+|[^a-zñ]+$/gi, "");
}

function ReadingBlock({ paragraphs, lessonDay, dispatch, savedWords, withTranslate }) {
  const [sel, setSel] = useState(null); // {token, core, translation, custom, saved}
  const [tr, setTr] = useState({}); // per-paragraph translate: {i:{open,text,fb,ref}}

  const onWordClick = (token) => {
    const core = coreOf(token);
    if (!core) return;
    const already = savedWords.some((w) => w.word === core);
    setSel({ token, core, translation: translateWord(core), custom: "", saved: already });
  };

  const doSave = () => {
    const t = sel.translation || sel.custom.trim();
    if (!t) return;
    dispatch({ type: "SAVE_WORD", word: sel.core, translation: t, lessonDay });
    setSel({ ...sel, translation: t, saved: true });
  };

  const setParaField = (i, patch) => setTr((s) => ({ ...s, [i]: { ...(s[i] || {}), ...patch } }));

  return (
    <div>
      {paragraphs.map((para, i) => {
        const tokens = para.es.split(/(\s+)/);
        const st = tr[i] || {};
        return (
          <div key={i} style={{ marginBottom: withTranslate ? 22 : 14 }}>
            <p
              style={{
                fontFamily: SERIF,
                fontSize: 18.5,
                lineHeight: 1.78,
                color: C.ink,
                margin: 0,
              }}
            >
              {tokens.map((tk, j) => {
                if (/^\s+$/.test(tk)) return tk;
                const isDrop = i === 0 && j === 0;
                return (
                  <span
                    key={j}
                    onClick={() => onWordClick(tk)}
                    style={{
                      cursor: "pointer",
                      borderRadius: 4,
                      transition: "background .12s",
                      padding: "0 1px",
                      background: sel && sel.token === tk ? C.accentSoft : "transparent",
                      boxShadow: savedWords.some((w) => w.word === coreOf(tk))
                        ? `inset 0 -2px 0 ${C.goodSoft}`
                        : "none",
                    }}
                  >
                    {isDrop ? (
                      <span
                        style={{
                          float: "left",
                          fontSize: 52,
                          lineHeight: 0.82,
                          paddingRight: 6,
                          paddingTop: 4,
                          fontFamily: SERIF,
                          color: C.primary,
                          fontWeight: 600,
                        }}
                      >
                        {tk.charAt(0)}
                      </span>
                    ) : null}
                    {isDrop ? tk.slice(1) : tk}
                  </span>
                );
              })}
            </p>

            {withTranslate && (
              <div style={{ marginTop: 8 }}>
                {!st.open ? (
                  <button
                    onClick={() => setParaField(i, { open: true, text: st.text || "" })}
                    style={{
                      background: "transparent",
                      border: "none",
                      color: C.primary,
                      fontSize: 13,
                      fontWeight: 600,
                      cursor: "pointer",
                      padding: 0,
                      fontFamily: SANS,
                    }}
                  >
                    + Перевести этот абзац
                  </button>
                ) : (
                  <div style={{ background: C.surface, border: `1px solid ${C.line2}`, borderRadius: 14, padding: 12 }}>
                    <div style={{ fontSize: 12, color: C.muted, marginBottom: 6, fontWeight: 600 }}>
                      Твой перевод абзаца
                    </div>
                    <Field rows={3} value={st.text || ""} onChange={(v) => setParaField(i, { text: v })} placeholder="Переведи абзац своими словами…" />
                    <div style={{ display: "flex", gap: 8, marginTop: 8, flexWrap: "wrap" }}>
                      <Btn size="sm" onClick={() => setParaField(i, { fb: analyzeTranslation(st.text || "", para) })}>
                        Проверить понимание
                      </Btn>
                      {st.fb && !st.ref && (
                        <Btn size="sm" variant="secondary" onClick={() => setParaField(i, { ref: true })}>
                          Показать эталон
                        </Btn>
                      )}
                    </div>
                    {st.fb && (
                      <div style={{ marginTop: 10, fontSize: 13.5, color: C.ink2, lineHeight: 1.5 }}>
                        {st.fb.remarks.map((r, k) => (
                          <div key={k} style={{ marginBottom: 4 }}>
                            {r}
                          </div>
                        ))}
                        {st.fb.hints.length > 0 && (
                          <div style={{ marginTop: 6 }}>
                            <div style={{ fontWeight: 700, color: C.ink, marginBottom: 3 }}>На что обратить внимание:</div>
                            {st.fb.hints.map((h, k) => (
                              <div key={k} style={{ display: "flex", gap: 6, marginBottom: 3 }}>
                                <span style={{ color: C.accent }}>•</span>
                                <span>{h}</span>
                              </div>
                            ))}
                          </div>
                        )}
                        <div style={{ marginTop: 6, fontSize: 12.5, color: C.muted }}>
                          Эталон показывается только когда ты сам(а) откроешь его — сравни со своим переводом.
                        </div>
                      </div>
                    )}
                    {st.ref && (
                      <div style={{ marginTop: 10, background: C.primarySoft, borderRadius: 12, padding: "10px 12px" }}>
                        <div style={{ fontSize: 11.5, fontWeight: 700, color: C.primaryDeep, marginBottom: 4, letterSpacing: 0.5 }}>
                          ЭТАЛОННЫЙ ПЕРЕВОД
                        </div>
                        <div style={{ fontSize: 14.5, color: C.ink, lineHeight: 1.55, fontFamily: SERIF }}>{para.ref}</div>
                      </div>
                    )}
                  </div>
                )}
              </div>
            )}
          </div>
        );
      })}

      {/* Карточка слова (снизу, над навигацией) */}
      {sel && (
        <div
          style={{
            position: "fixed",
            left: 0,
            right: 0,
            bottom: 74,
            display: "flex",
            justifyContent: "center",
            padding: "0 12px",
            zIndex: 50,
            pointerEvents: "none",
          }}
        >
          <div
            style={{
              pointerEvents: "auto",
              width: "100%",
              maxWidth: 536,
              background: C.card,
              border: `1px solid ${C.line}`,
              borderRadius: 18,
              boxShadow: "0 12px 40px rgba(28,30,36,.16)",
              padding: 16,
            }}
          >
            <div style={{ display: "flex", justifyContent: "space-between", alignItems: "flex-start" }}>
              <div>
                <div style={{ fontFamily: SERIF, fontSize: 22, color: C.ink, fontWeight: 600 }}>{sel.core}</div>
                {sel.translation ? (
                  <div style={{ fontSize: 15, color: C.ink2, marginTop: 2 }}>{sel.translation}</div>
                ) : (
                  <div style={{ fontSize: 13, color: C.muted, marginTop: 2 }}>Перевода нет в словаре — впиши свой:</div>
                )}
              </div>
              <button onClick={() => setSel(null)} style={{ background: "transparent", border: "none", cursor: "pointer", color: C.muted, padding: 4 }}>
                <Icon name="x" size={18} />
              </button>
            </div>

            {!sel.translation && (
              <div style={{ marginTop: 10 }}>
                <Field value={sel.custom} onChange={(v) => setSel({ ...sel, custom: v })} placeholder="Твой перевод…" />
              </div>
            )}

            <div style={{ marginTop: 12 }}>
              {sel.saved ? (
                <div style={{ display: "flex", alignItems: "center", gap: 7, color: C.good, fontSize: 14, fontWeight: 600 }}>
                  <Icon name="check" size={17} color={C.good} /> В словаре
                </div>
              ) : (
                <Btn full onClick={doSave} disabled={!sel.translation && !sel.custom.trim()}>
                  Сохранить в словарь
                </Btn>
              )}
            </div>
          </div>
        </div>
      )}
    </div>
  );
}

/* ------------------------------------------------------------------ */
/* Вопрос (mcq / fill / open)                                          */
/* ------------------------------------------------------------------ */
function Question({ item, onResult }) {
  const [phase, setPhase] = useState("idle"); // idle | checked | revealed
  const [sel, setSel] = useState("");
  const [text, setText] = useState("");
  const [ok, setOk] = useState(null);

  const correctText =
    item.type === "mcq" ? item.answer : item.type === "fill" ? item.accepted[0] : item.model;

  const finish = (isOk, val) => {
    setOk(isOk);
    setPhase("checked");
    onResult(isOk, val);
  };

  return (
    <Card pad={16} style={{ marginBottom: 12, borderColor: phase === "checked" ? (ok ? C.good : C.bad) : C.line, borderWidth: phase === "checked" ? 1.5 : 1 }}>
      <div style={{ fontSize: 15.5, fontFamily: SERIF, color: C.ink, lineHeight: 1.5, marginBottom: 12 }}>{item.q}</div>

      {item.type === "mcq" && (
        <div style={{ display: "flex", flexDirection: "column", gap: 8 }}>
          {item.options.map((opt) => {
            const chosen = sel === opt;
            const isAns = norm(opt) === norm(item.answer);
            let bg = C.surface,
              bd = C.line,
              col = C.ink;
            if (phase === "checked") {
              if (chosen && ok) {
                bg = C.goodSoft;
                bd = C.good;
                col = C.good;
              } else if (chosen && !ok) {
                bg = C.badSoft;
                bd = C.bad;
                col = C.bad;
              } else if (isAns) {
                bg = C.goodSoft;
                bd = C.good;
              }
            }
            return (
              <button
                key={opt}
                onClick={() => {
                  if (phase !== "idle") return;
                  setSel(opt);
                  finish(isAns, opt);
                }}
                style={{
                  textAlign: "left",
                  background: bg,
                  border: `1.5px solid ${bd}`,
                  color: col,
                  borderRadius: 12,
                  padding: "11px 13px",
                  fontSize: 14.5,
                  fontFamily: SERIF,
                  cursor: phase === "idle" ? "pointer" : "default",
                }}
              >
                {opt}
              </button>
            );
          })}
        </div>
      )}

      {item.type === "fill" && (
        <div>
          {item.hint && phase === "idle" && (
            <div style={{ fontSize: 12.5, color: C.muted, marginBottom: 6 }}>подсказка: {item.hint}</div>
          )}
          <Field value={text} onChange={setText} placeholder="Впиши ответ…" />
          {phase === "idle" ? (
            <div style={{ marginTop: 8 }}>
              <Btn size="sm" disabled={!text.trim()} onClick={() => finish(item.accepted.some((x) => norm(x) === norm(text)), text)}>
                Проверить
              </Btn>
            </div>
          ) : (
            <div style={{ marginTop: 8, fontSize: 13.5 }}>
              {ok ? (
                <span style={{ color: C.good, fontWeight: 600 }}>Верно!</span>
              ) : (
                <span style={{ color: C.bad, fontWeight: 600 }}>
                  Почти. Правильно: {correctText}
                </span>
              )}
            </div>
          )}
        </div>
      )}

      {item.type === "open" && (
        <div>
          {phase === "idle" && (
            <>
              <Field rows={2} value={text} onChange={setText} placeholder="Ответь на испанском или своими словами…" />
              <div style={{ marginTop: 8 }}>
                <Btn size="sm" onClick={() => setPhase("revealed")}>Проверить</Btn>
              </div>
            </>
          )}
          {phase === "revealed" && (
            <div>
              <div style={{ background: C.primarySoft, borderRadius: 12, padding: "10px 12px", marginBottom: 10 }}>
                <div style={{ fontSize: 11.5, fontWeight: 700, color: C.primaryDeep, marginBottom: 3, letterSpacing: 0.5 }}>ОБРАЗЕЦ ОТВЕТА</div>
                <div style={{ fontSize: 14.5, fontFamily: SERIF, color: C.ink }}>{item.model}</div>
              </div>
              <div style={{ fontSize: 13, color: C.ink2, marginBottom: 8 }}>Сравни со своим ответом:</div>
              <div style={{ display: "flex", gap: 8 }}>
                <Btn size="sm" variant="good" onClick={() => finish(true, text)}>Ответил(а) верно</Btn>
                <Btn size="sm" variant="danger" onClick={() => finish(false, text)}>Стоит повторить</Btn>
              </div>
            </div>
          )}
          {phase === "checked" && (
            <div style={{ fontSize: 13.5, color: ok ? C.good : C.bad, fontWeight: 600 }}>
              {ok ? "Отмечено как верно" : "Добавлено в «Мои ошибки» для повторения"}
            </div>
          )}
        </div>
      )}
    </Card>
  );
}

function MiniQuiz({ items, onItemResult, onComplete, ctaLabel }) {
  const [done, setDone] = useState({});
  const all = items.length > 0 && Object.keys(done).length >= items.length;
  return (
    <div>
      {items.map((it, i) => (
        <Question
          key={i}
          item={it}
          onResult={(ok, val) => {
            onItemResult(it, i, ok, val);
            setDone((d) => ({ ...d, [i]: true }));
          }}
        />
      ))}
      <Btn full size="lg" disabled={!all} onClick={onComplete} style={{ marginTop: 4 }}>
        {ctaLabel || "Продолжить"} →
      </Btn>
    </div>
  );
}

/* ------------------------------------------------------------------ */
/* Шаги дня                                                            */
/* ------------------------------------------------------------------ */
const STEP_META = [
  { key: "review", label: "Повторение", icon: "refresh" },
  { key: "text", label: "Текст", icon: "read" },
  { key: "vocab", label: "Лексика", icon: "book2" },
  { key: "comp", label: "Понимание", icon: "target" },
  { key: "grammar", label: "Грамматика", icon: "sliders" },
  { key: "writing", label: "Письмо", icon: "pen" },
  { key: "recap", label: "Итог", icon: "check" },
];

function StepHeader({ step, title }) {
  return (
    <div style={{ marginBottom: 14 }}>
      <div style={{ display: "flex", gap: 5, marginBottom: 10 }}>
        {STEP_META.map((s, i) => (
          <div
            key={s.key}
            style={{
              flex: 1,
              height: 4,
              borderRadius: 2,
              background: i < step ? C.good : i === step ? C.primary : C.line,
            }}
          />
        ))}
      </div>
      <div style={{ display: "flex", justifyContent: "space-between", alignItems: "baseline" }}>
        <Eyebrow color={C.primary}>
          Шаг {step + 1} из 7 · {STEP_META[step].label}
        </Eyebrow>
      </div>
      {title && <div style={{ fontFamily: SERIF, fontSize: 21, color: C.ink, fontWeight: 600, marginTop: 6 }}>{title}</div>}
    </div>
  );
}

function ReviewStep({ state, dispatch, onDone }) {
  const open = state.mistakes.filter((m) => !m.resolved);
  const items = open.slice(0, 3).map((m) => ({
    _id: m.id,
    topic: m.topic,
    type: m.type === "mcq" ? "mcq" : m.type === "open" || m.type === "vocab" ? "open" : "fill",
    q: m.prompt,
    options: m.options,
    answer: m.correct,
    accepted: [m.correct],
    model: m.correct,
  }));

  const onRes = (it, i, ok) => {
    if (ok) {
      dispatch({ type: "RESOLVE_MISTAKE", id: it._id });
      dispatch({ type: "ADJUST_TOPIC", topic: it.topic, delta: 8 });
    } else {
      dispatch({ type: "ADJUST_TOPIC", topic: it.topic, delta: -3 });
    }
  };

  if (items.length === 0) {
    return (
      <div>
        <Card>
          <div style={{ display: "flex", gap: 12, alignItems: "center" }}>
            <div style={{ width: 42, height: 42, borderRadius: 12, background: C.goodSoft, display: "flex", alignItems: "center", justifyContent: "center" }}>
              <Icon name="check" size={22} color={C.good} />
            </div>
            <div>
              <div style={{ fontWeight: 700, color: C.ink, fontSize: 15 }}>Повторять пока нечего</div>
              <div style={{ fontSize: 13.5, color: C.ink2, marginTop: 2 }}>Ошибок в очереди нет — начнём урок с чистого листа.</div>
            </div>
          </div>
        </Card>
        <Btn full size="lg" onClick={onDone} style={{ marginTop: 12 }}>
          Начать урок →
        </Btn>
      </div>
    );
  }

  return (
    <div>
      <Card pad={14} style={{ marginBottom: 14, background: C.accentSoft, border: "none" }}>
        <div style={{ fontSize: 13.5, color: "#6E4E12", lineHeight: 1.5 }}>
          Сначала — короткое повторение прошлых ошибок. Ответишь верно — тема уйдёт из очереди.
        </div>
      </Card>
      <MiniQuiz items={items} onItemResult={onRes} onComplete={onDone} ctaLabel="К тексту дня" />
    </div>
  );
}

function TextStep({ lesson, state, dispatch, onDone }) {
  return (
    <div>
      <Card pad={14} style={{ marginBottom: 14 }}>
        <div style={{ fontSize: 13.5, color: C.ink2, lineHeight: 1.5 }}>
          Читай спокойно. Нажми на <b>любое слово</b>, чтобы увидеть перевод и сохранить его в словарь. Подчёркнутые слова уже сохранены.
        </div>
      </Card>
      <Card>
        <ReadingBlock paragraphs={lesson.paragraphs} lessonDay={lesson.day} dispatch={dispatch} savedWords={state.savedWords} withTranslate={false} />
      </Card>
      <Btn full size="lg" onClick={onDone} style={{ marginTop: 12 }}>
        Разобрать лексику →
      </Btn>
    </div>
  );
}

function VocabStep({ lesson, dispatch, savedWords, onDone }) {
  const [i, setI] = useState(0);
  const [flip, setFlip] = useState(false);
  const v = lesson.vocab[i];
  const saved = savedWords.some((w) => w.word === coreOf(v.es.split(" ")[0]));

  const next = () => {
    if (i + 1 >= lesson.vocab.length) onDone();
    else {
      setI(i + 1);
      setFlip(false);
    }
  };

  return (
    <div>
      <div style={{ textAlign: "center", fontSize: 12.5, color: C.muted, marginBottom: 10 }}>
        Слово {i + 1} из {lesson.vocab.length}
      </div>
      <Card pad={26} style={{ minHeight: 190, display: "flex", flexDirection: "column", justifyContent: "center", textAlign: "center" }}>
        <div style={{ fontFamily: SERIF, fontSize: 30, color: C.ink, fontWeight: 600 }}>{v.es}</div>
        <div style={{ fontSize: 14, color: C.muted, marginTop: 10, fontStyle: "italic", fontFamily: SERIF }}>«{v.ex}»</div>
        {flip ? (
          <div style={{ marginTop: 16, fontSize: 18, color: C.primary, fontWeight: 600 }}>{v.ru}</div>
        ) : (
          <div style={{ marginTop: 16 }}>
            <Btn variant="subtle" onClick={() => setFlip(true)}>
              Показать перевод
            </Btn>
          </div>
        )}
      </Card>

      {flip && (
        <div style={{ display: "flex", gap: 8, marginTop: 12 }}>
          {!saved && (
            <Btn variant="secondary" onClick={() => dispatch({ type: "SAVE_WORD", word: coreOf(v.es.split(" ")[0]), translation: v.ru, lessonDay: lesson.day })}>
              В словарь
            </Btn>
          )}
          <Btn
            variant="danger"
            style={{ flex: 1 }}
            onClick={() => {
              const w = v.es.split(" ")[0];
              dispatch({
                type: "LOG_MISTAKE",
                mistake: { id: `d${lesson.day}-vocab-${i}`, lessonDay: lesson.day, type: "vocab", topic: T_LEX, prompt: `Что означает «${v.es}»?`, correct: v.ru, userAnswer: "" },
              });
              dispatch({ type: "ADJUST_TOPIC", topic: T_LEX, delta: -3 });
              next();
            }}
          >
            Повторить позже
          </Btn>
          <Btn
            variant="good"
            style={{ flex: 1 }}
            onClick={() => {
              dispatch({ type: "ADJUST_TOPIC", topic: T_LEX, delta: 3 });
              next();
            }}
          >
            Знаю
          </Btn>
        </div>
      )}
    </div>
  );
}

function ComprehensionStep({ lesson, dispatch, onDone }) {
  const items = lesson.comprehension;
  const onRes = (it, i, ok, val) => {
    const correct = it.type === "mcq" ? it.answer : it.model;
    if (!ok) {
      dispatch({
        type: "LOG_MISTAKE",
        mistake: { id: `d${lesson.day}-comp-${i}`, lessonDay: lesson.day, type: it.type, topic: T_LECT, prompt: it.q, options: it.options, correct, userAnswer: val },
      });
      dispatch({ type: "ADJUST_TOPIC", topic: T_LECT, delta: -3 });
    } else {
      dispatch({ type: "ADJUST_TOPIC", topic: T_LECT, delta: 3 });
    }
  };
  return (
    <div>
      <div style={{ fontSize: 13.5, color: C.ink2, marginBottom: 14, lineHeight: 1.5 }}>
        Ответь на вопросы по тексту. Открытые вопросы проверяешь сам(а) — по образцу.
      </div>
      <MiniQuiz items={items} onItemResult={onRes} onComplete={onDone} ctaLabel="К грамматике" />
    </div>
  );
}

function GrammarStep({ lesson, dispatch, weakTopic, onDone }) {
  const [phase, setPhase] = useState("main"); // main | extra
  const items = lesson.grammar.items.map((it) => ({ ...it, type: "fill" }));

  // адаптивный вопрос из слабой темы
  const extra = useMemo(() => {
    if (!weakTopic) return null;
    if (EXTRA_PRACTICE[weakTopic]) {
      const bank = EXTRA_PRACTICE[weakTopic];
      return { ...bank[lesson.day % bank.length], topic: weakTopic, _adaptive: true };
    }
    if (weakTopic === T_LEX) {
      const idx = lesson.day % lesson.vocab.length;
      const v = lesson.vocab[idx];
      const others = lesson.vocab.filter((_, k) => k !== idx).slice(0, 2).map((x) => x.ru);
      return { type: "mcq", topic: T_LEX, _adaptive: true, q: `Что означает «${v.es}»?`, answer: v.ru, options: [v.ru, ...others] };
    }
    return null;
  }, [weakTopic, lesson.day]);

  const onMain = (it, i, ok, val) => {
    if (!ok) {
      dispatch({
        type: "LOG_MISTAKE",
        mistake: { id: `d${lesson.day}-gram-${i}`, lessonDay: lesson.day, type: "fill", topic: lesson.grammar.topic, prompt: it.q, correct: it.accepted[0], userAnswer: val },
      });
      dispatch({ type: "ADJUST_TOPIC", topic: lesson.grammar.topic, delta: -4 });
    } else {
      dispatch({ type: "ADJUST_TOPIC", topic: lesson.grammar.topic, delta: 4 });
    }
  };

  const finishMain = () => {
    if (extra) setPhase("extra");
    else onDone();
  };

  return (
    <div>
      <Card style={{ marginBottom: 14, background: C.primarySoft, border: "none" }}>
        <Eyebrow color={C.primary}>Грамматика · {lesson.grammar.topic}</Eyebrow>
        <div style={{ fontSize: 14, color: C.ink, lineHeight: 1.55, marginTop: 8 }}>{lesson.grammar.explanation}</div>
      </Card>

      {phase === "main" && <MiniQuiz items={items} onItemResult={onMain} onComplete={finishMain} ctaLabel={extra ? "Ещё одно задание" : "К письму"} />}

      {phase === "extra" && extra && (
        <div>
          <Card pad={12} style={{ marginBottom: 12, background: C.accentSoft, border: "none" }}>
            <div style={{ fontSize: 12.5, color: "#6E4E12" }}>
              <b>Адаптивное повторение.</b> Это задание добавлено, потому что тема «{weakTopic}» пока западает.
            </div>
          </Card>
          <Question
            item={extra}
            onResult={(ok) => dispatch({ type: "ADJUST_TOPIC", topic: extra.topic, delta: ok ? 6 : -2 })}
          />
          <Btn full size="lg" onClick={onDone}>
            К письму →
          </Btn>
        </div>
      )}
    </div>
  );
}

function WritingStep({ lesson, dispatch, savedText, onDone }) {
  const [text, setText] = useState(savedText || "");
  const [fb, setFb] = useState(null);
  const [showModel, setShowModel] = useState(false);

  const check = () => {
    setFb(analyzeWriting(text, lesson.grammar.topic));
    dispatch({ type: "SAVE_WRITING", lessonDay: lesson.day, prompt: lesson.writing.prompt, text });
  };

  return (
    <div>
      <Card style={{ marginBottom: 14 }}>
        <Eyebrow color={C.accent}>Задание</Eyebrow>
        <div style={{ fontFamily: SERIF, fontSize: 16, color: C.ink, lineHeight: 1.5, marginTop: 8 }}>{lesson.writing.prompt}</div>
        {lesson.writing.promptRu && <div style={{ fontSize: 13, color: C.muted, marginTop: 6 }}>{lesson.writing.promptRu}</div>}
      </Card>

      <Field rows={5} value={text} onChange={setText} placeholder="Напиши свой ответ на испанском…" />

      <div style={{ display: "flex", gap: 8, marginTop: 10, flexWrap: "wrap" }}>
        <Btn onClick={check} disabled={!text.trim()}>
          Получить обратную связь
        </Btn>
        {fb && !showModel && (
          <Btn variant="secondary" onClick={() => setShowModel(true)}>
            Показать пример
          </Btn>
        )}
      </div>

      {fb && (
        <Card pad={16} style={{ marginTop: 12 }}>
          <div style={{ fontSize: 12.5, color: C.muted, marginBottom: 8 }}>Слов: {fb.words}</div>
          {fb.remarks.map((r, i) => (
            <div key={i} style={{ fontSize: 14, color: C.ink2, marginBottom: 5, lineHeight: 1.45 }}>
              {r}
            </div>
          ))}
          <div style={{ marginTop: 10, paddingTop: 10, borderTop: `1px solid ${C.line2}` }}>
            <div style={{ fontWeight: 700, color: C.ink, fontSize: 13, marginBottom: 6 }}>Проверь себя:</div>
            {lesson.writing.checklist.map((c, i) => (
              <div key={i} style={{ display: "flex", gap: 7, marginBottom: 4, fontSize: 13.5, color: C.ink2 }}>
                <span style={{ color: C.accent }}>□</span> {c}
              </div>
            ))}
          </div>
          <div style={{ marginTop: 8, fontSize: 12.5, color: C.muted }}>
            Пример появляется, только когда ты сам(а) откроешь его.
          </div>
        </Card>
      )}

      {showModel && (
        <Card pad={16} style={{ marginTop: 12, background: C.primarySoft, border: "none" }}>
          <div style={{ fontSize: 11.5, fontWeight: 700, color: C.primaryDeep, marginBottom: 6, letterSpacing: 0.5 }}>ПРИМЕР ОТВЕТА</div>
          <div style={{ fontFamily: SERIF, fontSize: 15, color: C.ink, lineHeight: 1.6 }}>{lesson.writing.model}</div>
        </Card>
      )}

      <Btn full size="lg" disabled={!fb} onClick={onDone} style={{ marginTop: 14 }}>
        Финальное повторение →
      </Btn>
    </div>
  );
}

function RecapStep({ lesson, state, onFinish }) {
  const mistakesToday = state.mistakes.filter((m) => m.lessonDay === lesson.day && !m.resolved).length;
  const savedToday = state.savedWords.filter((w) => w.lessonDay === lesson.day).length;
  return (
    <div>
      <Card>
        <Eyebrow color={C.good}>Итог дня {lesson.day}</Eyebrow>
        <div style={{ fontFamily: SERIF, fontSize: 20, color: C.ink, fontWeight: 600, marginTop: 6 }}>{lesson.titleRu}</div>

        <div style={{ marginTop: 16 }}>
          <div style={{ fontSize: 12.5, fontWeight: 700, color: C.muted, letterSpacing: 0.5, marginBottom: 8 }}>ГРАММАТИКА</div>
          <div style={{ fontSize: 14, color: C.ink2 }}>Сегодня ты отрабатывал(а) тему: <b style={{ color: C.ink }}>{lesson.grammar.topic}</b>.</div>
        </div>

        <div style={{ marginTop: 16 }}>
          <div style={{ fontSize: 12.5, fontWeight: 700, color: C.muted, letterSpacing: 0.5, marginBottom: 8 }}>СЛОВА УРОКА</div>
          <div style={{ display: "flex", flexWrap: "wrap", gap: 6 }}>
            {lesson.vocab.map((v) => (
              <span key={v.es} style={{ fontSize: 13, background: C.surface, border: `1px solid ${C.line2}`, borderRadius: 8, padding: "4px 9px", fontFamily: SERIF }}>
                {v.es.split(" ")[0]} — {v.ru.split(",")[0]}
              </span>
            ))}
          </div>
        </div>

        <div style={{ display: "flex", gap: 10, marginTop: 18 }}>
          <div style={{ flex: 1, background: C.goodSoft, borderRadius: 12, padding: "12px 14px" }}>
            <div style={{ fontSize: 22, fontWeight: 700, color: C.good }}>{savedToday}</div>
            <div style={{ fontSize: 12, color: C.ink2 }}>слов в словарь</div>
          </div>
          <div style={{ flex: 1, background: mistakesToday ? C.badSoft : C.surface, borderRadius: 12, padding: "12px 14px" }}>
            <div style={{ fontSize: 22, fontWeight: 700, color: mistakesToday ? C.bad : C.muted }}>{mistakesToday}</div>
            <div style={{ fontSize: 12, color: C.ink2 }}>ошибок на повтор</div>
          </div>
        </div>
        {mistakesToday > 0 && (
          <div style={{ fontSize: 12.5, color: C.muted, marginTop: 10 }}>
            Ошибки добавлены в раздел «Мои ошибки» — завтрашний урок начнётся с их повторения.
          </div>
        )}
      </Card>
      <Btn full size="lg" variant="good" onClick={onFinish} style={{ marginTop: 14 }}>
        Завершить день ✓
      </Btn>
    </div>
  );
}

/* ------------------------------------------------------------------ */
/* Раздел «Сегодня»                                                    */
/* ------------------------------------------------------------------ */
function TodayView({ state, dispatch, weakTopic, setTab }) {
  const day = state.currentDay;
  const [step, setStep] = useState(0);
  useEffect(() => {
    setStep(0);
  }, [day]);

  if (day > LESSONS.length) {
    return (
      <div style={{ paddingTop: 8 }}>
        <Card pad={24} style={{ textAlign: "center" }}>
          <div style={{ width: 56, height: 56, borderRadius: 16, background: C.accentSoft, display: "flex", alignItems: "center", justifyContent: "center", margin: "0 auto 14px" }}>
            <Icon name="spark" size={28} color={C.accent} />
          </div>
          <div style={{ fontFamily: SERIF, fontSize: 22, fontWeight: 600, color: C.ink }}>Все 7 дней пройдены</div>
          <div style={{ fontSize: 14, color: C.ink2, marginTop: 8, lineHeight: 1.55 }}>
            Ты закончил(а) демо-программу. Дальше сюда подключится генерация новых уроков через Claude API — они будут учитывать твои слабые темы. А пока можно перечитывать тексты и повторять ошибки.
          </div>
          <div style={{ display: "flex", gap: 8, marginTop: 18 }}>
            <Btn full variant="secondary" onClick={() => setTab("read")}>
              К чтению
            </Btn>
            <Btn full onClick={() => setTab("mistakes")}>
              Повторить ошибки
            </Btn>
          </div>
        </Card>
      </div>
    );
  }

  const lesson = LESSONS[day - 1];
  const savedWriting = (state.writings.find((w) => w.lessonDay === day) || {}).text;

  const go = (n) => setStep(n);
  const finishDay = () => dispatch({ type: "COMPLETE_DAY", day });

  return (
    <div style={{ paddingTop: 8 }}>
      <div style={{ marginBottom: 14 }}>
        <Eyebrow>
          День {day} · {lesson.level}
        </Eyebrow>
        <div style={{ fontFamily: SERIF, fontSize: 26, fontWeight: 600, color: C.ink, marginTop: 4, lineHeight: 1.15 }}>{lesson.title}</div>
        <div style={{ fontSize: 13.5, color: C.muted, marginTop: 3 }}>{lesson.titleRu}</div>
      </div>

      <StepHeader step={step} />

      {step === 0 && <ReviewStep state={state} dispatch={dispatch} onDone={() => go(1)} />}
      {step === 1 && <TextStep lesson={lesson} state={state} dispatch={dispatch} onDone={() => go(2)} />}
      {step === 2 && <VocabStep lesson={lesson} dispatch={dispatch} savedWords={state.savedWords} onDone={() => go(3)} />}
      {step === 3 && <ComprehensionStep lesson={lesson} dispatch={dispatch} onDone={() => go(4)} />}
      {step === 4 && <GrammarStep lesson={lesson} dispatch={dispatch} weakTopic={weakTopic} onDone={() => go(5)} />}
      {step === 5 && <WritingStep lesson={lesson} dispatch={dispatch} savedText={savedWriting} onDone={() => go(6)} />}
      {step === 6 && <RecapStep lesson={lesson} state={state} onFinish={finishDay} />}

      {day <= LESSONS.length && (
        <div style={{ textAlign: "center", fontSize: 11.5, color: C.muted, marginTop: 18 }}>
          Обычно — один урок в день. Для демо можно проходить дни подряд.
        </div>
      )}
    </div>
  );
}

/* ------------------------------------------------------------------ */
/* Раздел «Чтение»                                                     */
/* ------------------------------------------------------------------ */
function ReadingView({ state, dispatch }) {
  const [day, setDay] = useState(Math.min(state.currentDay, LESSONS.length) || 1);
  const lesson = LESSONS[day - 1];
  return (
    <div style={{ paddingTop: 8 }}>
      <Eyebrow>Библиотека текстов</Eyebrow>
      <div style={{ fontFamily: SERIF, fontSize: 24, fontWeight: 600, color: C.ink, marginTop: 4, marginBottom: 14 }}>Чтение</div>

      <div style={{ display: "flex", gap: 6, overflowX: "auto", paddingBottom: 4, marginBottom: 14 }}>
        {LESSONS.map((l) => (
          <button
            key={l.day}
            onClick={() => setDay(l.day)}
            style={{
              flexShrink: 0,
              border: `1px solid ${day === l.day ? C.primary : C.line}`,
              background: day === l.day ? C.primary : C.card,
              color: day === l.day ? "#fff" : C.ink2,
              borderRadius: 10,
              padding: "7px 12px",
              fontSize: 13,
              fontWeight: 600,
              cursor: "pointer",
              fontFamily: SANS,
            }}
          >
            День {l.day}
          </button>
        ))}
      </div>

      <div style={{ marginBottom: 14 }}>
        <div style={{ fontFamily: SERIF, fontSize: 20, fontWeight: 600, color: C.ink }}>{lesson.title}</div>
        <div style={{ fontSize: 13, color: C.muted, marginTop: 2 }}>
          {lesson.titleRu} · нажми на слово для перевода
        </div>
      </div>

      <Card pad={22}>
        <ReadingBlock paragraphs={lesson.paragraphs} lessonDay={lesson.day} dispatch={dispatch} savedWords={state.savedWords} withTranslate={true} />
      </Card>
    </div>
  );
}

/* ------------------------------------------------------------------ */
/* Раздел «Словарь»                                                    */
/* ------------------------------------------------------------------ */
function DictionaryView({ state, dispatch }) {
  const [q, setQ] = useState("");
  const [review, setReview] = useState(false);
  const [ri, setRi] = useState(0);
  const [flip, setFlip] = useState(false);

  const words = [...state.savedWords].sort((a, b) => b.addedAt - a.addedAt);
  const filtered = q.trim() ? words.filter((w) => w.word.includes(q.toLowerCase()) || w.translation.toLowerCase().includes(q.toLowerCase())) : words;

  if (review && words.length > 0) {
    const w = words[ri % words.length];
    return (
      <div style={{ paddingTop: 8 }}>
        <div style={{ display: "flex", justifyContent: "space-between", alignItems: "center", marginBottom: 14 }}>
          <div style={{ fontFamily: SERIF, fontSize: 24, fontWeight: 600, color: C.ink }}>Повторение</div>
          <Btn size="sm" variant="ghost" onClick={() => setReview(false)}>
            Закрыть
          </Btn>
        </div>
        <div style={{ textAlign: "center", fontSize: 12.5, color: C.muted, marginBottom: 10 }}>
          {(ri % words.length) + 1} из {words.length}
        </div>
        <Card pad={28} style={{ minHeight: 170, display: "flex", flexDirection: "column", justifyContent: "center", textAlign: "center" }}>
          <div style={{ fontFamily: SERIF, fontSize: 30, fontWeight: 600, color: C.ink }}>{w.word}</div>
          {flip ? (
            <div style={{ marginTop: 14, fontSize: 18, color: C.primary, fontWeight: 600 }}>{w.translation}</div>
          ) : (
            <div style={{ marginTop: 16 }}>
              <Btn variant="subtle" onClick={() => setFlip(true)}>
                Показать перевод
              </Btn>
            </div>
          )}
        </Card>
        <Btn
          full
          size="lg"
          style={{ marginTop: 14 }}
          onClick={() => {
            setRi(ri + 1);
            setFlip(false);
          }}
        >
          Следующее →
        </Btn>
      </div>
    );
  }

  return (
    <div style={{ paddingTop: 8 }}>
      <Eyebrow>{words.length} слов</Eyebrow>
      <div style={{ display: "flex", justifyContent: "space-between", alignItems: "flex-end", marginTop: 4, marginBottom: 14 }}>
        <div style={{ fontFamily: SERIF, fontSize: 24, fontWeight: 600, color: C.ink }}>Мой словарь</div>
        {words.length > 0 && (
          <Btn size="sm" variant="subtle" onClick={() => { setReview(true); setRi(0); setFlip(false); }}>
            Повторять
          </Btn>
        )}
      </div>

      {words.length === 0 ? (
        <Card pad={24} style={{ textAlign: "center" }}>
          <div style={{ width: 46, height: 46, borderRadius: 12, background: C.primarySoft, display: "flex", alignItems: "center", justifyContent: "center", margin: "0 auto 12px" }}>
            <Icon name="dict" size={24} color={C.primary} />
          </div>
          <div style={{ fontWeight: 700, color: C.ink }}>Словарь пока пуст</div>
          <div style={{ fontSize: 13.5, color: C.ink2, marginTop: 6, lineHeight: 1.5 }}>
            Открой раздел «Чтение» или урок дня и нажимай на незнакомые слова — они появятся здесь.
          </div>
        </Card>
      ) : (
        <>
          <div style={{ marginBottom: 12 }}>
            <Field value={q} onChange={setQ} placeholder="Поиск по словам…" />
          </div>
          <div style={{ display: "flex", flexDirection: "column", gap: 8 }}>
            {filtered.map((w) => (
              <Card key={w.word} pad={13} style={{ display: "flex", justifyContent: "space-between", alignItems: "center" }}>
                <div>
                  <div style={{ fontFamily: SERIF, fontSize: 17, fontWeight: 600, color: C.ink }}>{w.word}</div>
                  <div style={{ fontSize: 13.5, color: C.ink2, marginTop: 1 }}>{w.translation}</div>
                </div>
                <div style={{ display: "flex", alignItems: "center", gap: 10 }}>
                  <span style={{ fontSize: 11, color: C.muted }}>день {w.lessonDay}</span>
                  <button onClick={() => dispatch({ type: "REMOVE_WORD", word: w.word })} style={{ background: "transparent", border: "none", cursor: "pointer", color: C.muted, padding: 4 }}>
                    <Icon name="trash" size={17} />
                  </button>
                </div>
              </Card>
            ))}
          </div>
        </>
      )}
    </div>
  );
}

/* ------------------------------------------------------------------ */
/* Раздел «Мои ошибки»                                                 */
/* ------------------------------------------------------------------ */
function MistakesView({ state, dispatch }) {
  const [practice, setPractice] = useState(false);
  const open = state.mistakes.filter((m) => !m.resolved);
  const resolved = state.mistakes.filter((m) => m.resolved);

  const byTopic = {};
  open.forEach((m) => {
    (byTopic[m.topic] = byTopic[m.topic] || []).push(m);
  });

  if (practice && open.length > 0) {
    const items = open.slice(0, 5).map((m) => ({
      _id: m.id,
      topic: m.topic,
      type: m.type === "mcq" ? "mcq" : m.type === "open" || m.type === "vocab" ? "open" : "fill",
      q: m.prompt,
      options: m.options,
      answer: m.correct,
      accepted: [m.correct],
      model: m.correct,
    }));
    return (
      <div style={{ paddingTop: 8 }}>
        <div style={{ display: "flex", justifyContent: "space-between", alignItems: "center", marginBottom: 14 }}>
          <div style={{ fontFamily: SERIF, fontSize: 24, fontWeight: 600, color: C.ink }}>Повторение ошибок</div>
          <Btn size="sm" variant="ghost" onClick={() => setPractice(false)}>
            Закрыть
          </Btn>
        </div>
        <MiniQuiz
          items={items}
          onItemResult={(it, i, ok) => {
            if (ok) {
              dispatch({ type: "RESOLVE_MISTAKE", id: it._id });
              dispatch({ type: "ADJUST_TOPIC", topic: it.topic, delta: 8 });
            } else {
              dispatch({ type: "ADJUST_TOPIC", topic: it.topic, delta: -3 });
            }
          }}
          onComplete={() => setPractice(false)}
          ctaLabel="Готово"
        />
      </div>
    );
  }

  return (
    <div style={{ paddingTop: 8 }}>
      <Eyebrow color={open.length ? C.bad : C.good}>{open.length} на повторении</Eyebrow>
      <div style={{ display: "flex", justifyContent: "space-between", alignItems: "flex-end", marginTop: 4, marginBottom: 14 }}>
        <div style={{ fontFamily: SERIF, fontSize: 24, fontWeight: 600, color: C.ink }}>Мои ошибки</div>
        {open.length > 0 && (
          <Btn size="sm" onClick={() => setPractice(true)}>
            Повторить
          </Btn>
        )}
      </div>

      {open.length === 0 ? (
        <Card pad={24} style={{ textAlign: "center" }}>
          <div style={{ width: 46, height: 46, borderRadius: 12, background: C.goodSoft, display: "flex", alignItems: "center", justifyContent: "center", margin: "0 auto 12px" }}>
            <Icon name="check" size={24} color={C.good} />
          </div>
          <div style={{ fontWeight: 700, color: C.ink }}>Чисто!</div>
          <div style={{ fontSize: 13.5, color: C.ink2, marginTop: 6, lineHeight: 1.5 }}>
            Нерешённых ошибок нет. Они появляются, когда ты ошибаешься в заданиях, и попадают в повторение на следующий день.
          </div>
        </Card>
      ) : (
        <>
          <Card pad={13} style={{ marginBottom: 14, background: C.primarySoft, border: "none" }}>
            <div style={{ fontSize: 13, color: C.primaryDeep, lineHeight: 1.5 }}>
              Новые задания учитывают эти темы: в уроке появляется дополнительный вопрос по самой слабой из них.
            </div>
          </Card>
          {Object.keys(byTopic).map((topic) => (
            <div key={topic} style={{ marginBottom: 18 }}>
              <div style={{ display: "flex", justifyContent: "space-between", alignItems: "center", marginBottom: 8 }}>
                <div style={{ fontSize: 13, fontWeight: 700, color: C.ink }}>{topic}</div>
                <div style={{ fontSize: 12, color: C.bad, fontWeight: 600 }}>{byTopic[topic].length}</div>
              </div>
              <div style={{ display: "flex", flexDirection: "column", gap: 8 }}>
                {byTopic[topic].map((m) => (
                  <Card key={m.id} pad={13}>
                    <div style={{ fontFamily: SERIF, fontSize: 14.5, color: C.ink, lineHeight: 1.4 }}>{m.prompt}</div>
                    {m.userAnswer ? (
                      <div style={{ fontSize: 12.5, color: C.bad, marginTop: 6 }}>твой ответ: {m.userAnswer}</div>
                    ) : null}
                    <div style={{ fontSize: 12.5, color: C.good, marginTop: 2 }}>верно: {m.correct}</div>
                  </Card>
                ))}
              </div>
            </div>
          ))}
        </>
      )}

      {resolved.length > 0 && (
        <div style={{ fontSize: 12.5, color: C.muted, textAlign: "center", marginTop: 8 }}>
          Исправлено ошибок: {resolved.length}
        </div>
      )}
    </div>
  );
}

/* ------------------------------------------------------------------ */
/* Раздел «Прогресс»                                                   */
/* ------------------------------------------------------------------ */
function ProgressView({ state, weakTopics }) {
  const daysDone = state.completedDays.length;
  const minutes = daysDone * 30;

  // тепловая карта последних 14 дней
  const heat = [];
  for (let i = 13; i >= 0; i--) {
    const d = new Date();
    d.setDate(d.getDate() - i);
    heat.push({ date: dstr(d), active: state.studyDates.includes(dstr(d)) });
  }

  const topics = Object.entries(state.topicScores).sort((a, b) => a[1] - b[1]);

  return (
    <div style={{ paddingTop: 8 }}>
      <Eyebrow>Твой прогресс</Eyebrow>
      <div style={{ fontFamily: SERIF, fontSize: 24, fontWeight: 600, color: C.ink, marginTop: 4, marginBottom: 14 }}>Прогресс</div>

      <div style={{ display: "flex", gap: 10, marginBottom: 12 }}>
        <Card pad={16} style={{ flex: 1 }}>
          <div style={{ display: "flex", alignItems: "center", gap: 6 }}>
            <Icon name="spark" size={18} color={C.accent} />
            <div style={{ fontSize: 26, fontWeight: 700, color: C.ink }}>{state.streak}</div>
          </div>
          <div style={{ fontSize: 12.5, color: C.muted, marginTop: 2 }}>дней подряд</div>
        </Card>
        <Card pad={16} style={{ flex: 1 }}>
          <div style={{ fontSize: 26, fontWeight: 700, color: C.ink }}>
            {daysDone}
            <span style={{ fontSize: 15, color: C.muted }}>/7</span>
          </div>
          <div style={{ fontSize: 12.5, color: C.muted, marginTop: 2 }}>уроков пройдено</div>
        </Card>
      </div>

      <div style={{ display: "flex", gap: 10, marginBottom: 16 }}>
        <Card pad={16} style={{ flex: 1 }}>
          <div style={{ fontSize: 26, fontWeight: 700, color: C.ink }}>{state.savedWords.length}</div>
          <div style={{ fontSize: 12.5, color: C.muted, marginTop: 2 }}>слов в словаре</div>
        </Card>
        <Card pad={16} style={{ flex: 1 }}>
          <div style={{ fontSize: 26, fontWeight: 700, color: C.ink }}>≈ {minutes}</div>
          <div style={{ fontSize: 12.5, color: C.muted, marginTop: 2 }}>минут занятий</div>
        </Card>
      </div>

      <Card style={{ marginBottom: 16 }}>
        <div style={{ fontSize: 13, fontWeight: 700, color: C.ink, marginBottom: 12 }}>Активность за 2 недели</div>
        <div style={{ display: "flex", gap: 5, justifyContent: "space-between" }}>
          {heat.map((h, i) => (
            <div
              key={i}
              title={h.date}
              style={{
                flex: 1,
                aspectRatio: "1",
                borderRadius: 5,
                background: h.active ? C.good : C.line2,
                maxWidth: 22,
              }}
            />
          ))}
        </div>
      </Card>

      {topics.length > 0 && (
        <Card style={{ marginBottom: 16 }}>
          <div style={{ fontSize: 13, fontWeight: 700, color: C.ink, marginBottom: 12 }}>Уверенность по темам</div>
          {topics.map(([t, sc]) => (
            <div key={t} style={{ marginBottom: 10 }}>
              <div style={{ display: "flex", justifyContent: "space-between", fontSize: 12.5, marginBottom: 4 }}>
                <span style={{ color: C.ink2 }}>{t}</span>
                <span style={{ color: C.muted }}>{Math.round(sc)}%</span>
              </div>
              <div style={{ height: 6, background: C.line2, borderRadius: 3, overflow: "hidden" }}>
                <div style={{ width: `${sc}%`, height: "100%", background: sc < 40 ? C.bad : sc < 70 ? C.accent : C.good, borderRadius: 3 }} />
              </div>
            </div>
          ))}
        </Card>
      )}

      {weakTopics.length > 0 && (
        <Card style={{ marginBottom: 16 }}>
          <div style={{ fontSize: 13, fontWeight: 700, color: C.ink, marginBottom: 10 }}>Темы для повторения</div>
          <div style={{ display: "flex", flexDirection: "column", gap: 8 }}>
            {weakTopics.map((w) => (
              <div key={w.topic} style={{ display: "flex", justifyContent: "space-between", alignItems: "center", background: C.badSoft, borderRadius: 10, padding: "9px 12px" }}>
                <span style={{ fontSize: 13.5, color: C.ink }}>{w.topic}</span>
                <span style={{ fontSize: 12, color: C.bad, fontWeight: 600 }}>{w.count} ошиб.</span>
              </div>
            ))}
          </div>
        </Card>
      )}

      <Card pad={14} style={{ background: C.surface, border: `1px dashed ${C.line}` }}>
        <div style={{ display: "flex", alignItems: "center", gap: 8, marginBottom: 6 }}>
          <Icon name="volume" size={18} color={C.muted} />
          <div style={{ fontSize: 13, fontWeight: 700, color: C.ink2 }}>Скоро</div>
        </div>
        <div style={{ fontSize: 13, color: C.muted, lineHeight: 1.5 }}>
          Аудирование, генерация уроков под твои ошибки через Claude API и синхронизация между устройствами.
        </div>
      </Card>
    </div>
  );
}

/* ------------------------------------------------------------------ */
/* Шапка + навигация                                                   */
/* ------------------------------------------------------------------ */
function Header({ state, dispatch }) {
  const [menu, setMenu] = useState(false);
  return (
    <div style={{ padding: "16px 16px 8px", position: "sticky", top: 0, background: C.paper, zIndex: 30 }}>
      <div style={{ display: "flex", justifyContent: "space-between", alignItems: "center" }}>
        <div style={{ display: "flex", alignItems: "baseline", gap: 8 }}>
          <span style={{ fontFamily: SERIF, fontSize: 22, fontWeight: 700, color: C.ink, letterSpacing: -0.3 }}>Leer</span>
          <span style={{ fontSize: 12, color: C.muted, letterSpacing: 0.5 }}>español · A2–B1</span>
        </div>
        <div style={{ display: "flex", alignItems: "center", gap: 10 }}>
          <div style={{ display: "flex", alignItems: "center", gap: 5, background: C.accentSoft, borderRadius: 20, padding: "4px 10px" }}>
            <Icon name="spark" size={14} color={C.accent} />
            <span style={{ fontSize: 13, fontWeight: 700, color: "#7A5410" }}>{state.streak}</span>
          </div>
          <button onClick={() => setMenu(!menu)} style={{ background: "transparent", border: "none", cursor: "pointer", color: C.muted, padding: 4 }}>
            <Icon name="sliders" size={20} />
          </button>
        </div>
      </div>
      {menu && (
        <Card pad={12} style={{ marginTop: 10 }}>
          <div style={{ fontSize: 12.5, color: C.ink2, marginBottom: 10 }}>Сбросить весь прогресс (слова, серию, ошибки)?</div>
          <div style={{ display: "flex", gap: 8 }}>
            <Btn size="sm" variant="danger" onClick={() => { dispatch({ type: "RESET" }); setMenu(false); }}>
              Да, сбросить
            </Btn>
            <Btn size="sm" variant="ghost" onClick={() => setMenu(false)}>
              Отмена
            </Btn>
          </div>
        </Card>
      )}
    </div>
  );
}

function BottomNav({ tab, setTab, openMistakes }) {
  const tabs = [
    { key: "today", label: "Сегодня", icon: "today" },
    { key: "read", label: "Чтение", icon: "read" },
    { key: "dict", label: "Словарь", icon: "dict" },
    { key: "mistakes", label: "Ошибки", icon: "target" },
    { key: "progress", label: "Прогресс", icon: "chart" },
  ];
  return (
    <nav style={{ position: "fixed", left: 0, right: 0, bottom: 0, zIndex: 40, background: "rgba(251,250,247,.92)", backdropFilter: "blur(8px)", borderTop: `1px solid ${C.line}` }}>
      <div style={{ maxWidth: 560, margin: "0 auto", display: "flex", padding: "6px 4px" }}>
        {tabs.map((t) => {
          const active = tab === t.key;
          return (
            <button
              key={t.key}
              onClick={() => setTab(t.key)}
              style={{ flex: 1, background: "transparent", border: "none", cursor: "pointer", padding: "6px 2px", display: "flex", flexDirection: "column", alignItems: "center", gap: 3, position: "relative" }}
            >
              <div style={{ color: active ? C.primary : C.muted }}>
                <Icon name={t.icon} size={22} stroke={active ? 2 : 1.7} />
              </div>
              <span style={{ fontSize: 10.5, fontWeight: active ? 700 : 500, color: active ? C.primary : C.muted, fontFamily: SANS }}>{t.label}</span>
              {t.key === "mistakes" && openMistakes > 0 && (
                <span style={{ position: "absolute", top: 2, right: "50%", marginRight: -18, background: C.bad, color: "#fff", fontSize: 9, fontWeight: 700, borderRadius: 8, minWidth: 15, height: 15, display: "flex", alignItems: "center", justifyContent: "center", padding: "0 3px" }}>
                  {openMistakes}
                </span>
              )}
            </button>
          );
        })}
      </div>
    </nav>
  );
}

/* ------------------------------------------------------------------ */
/* App                                                                 */
/* ------------------------------------------------------------------ */
export default function App() {
  const [state, dispatch] = useReducer(reducer, null);
  const [ready, setReady] = useState(false);
  const [tab, setTab] = useState("today");

  useEffect(() => {
    (async () => {
      const s = await loadState();
      dispatch({ type: "HYDRATE", payload: s || initialState() });
      setReady(true);
    })();
  }, []);

  useEffect(() => {
    if (ready && state) saveState(state);
  }, [state, ready]);

  const weakTopics = useMemo(() => {
    if (!state) return [];
    const counts = {};
    state.mistakes.filter((m) => !m.resolved).forEach((m) => {
      counts[m.topic] = (counts[m.topic] || 0) + 1;
    });
    return Object.entries(counts).sort((a, b) => b[1] - a[1]).map(([topic, count]) => ({ topic, count }));
  }, [state]);

  if (!ready || !state) {
    return (
      <div style={{ minHeight: "100vh", background: C.paper, display: "flex", alignItems: "center", justifyContent: "center", fontFamily: SERIF, color: C.muted }}>
        <div style={{ textAlign: "center" }}>
          <div style={{ fontSize: 28, fontWeight: 700, color: C.ink, letterSpacing: -0.5 }}>Leer</div>
          <div style={{ fontSize: 13, marginTop: 6 }}>загрузка…</div>
        </div>
      </div>
    );
  }

  const weakTopic = weakTopics[0] ? weakTopics[0].topic : null;
  const openMistakes = state.mistakes.filter((m) => !m.resolved).length;

  return (
    <div style={{ minHeight: "100vh", background: C.paper, color: C.ink, fontFamily: SANS }}>
      <div style={{ maxWidth: 560, margin: "0 auto", minHeight: "100vh", display: "flex", flexDirection: "column" }}>
        <Header state={state} dispatch={dispatch} />
        <main style={{ flex: 1, padding: "0 16px 100px" }}>
          {tab === "today" && <TodayView state={state} dispatch={dispatch} weakTopic={weakTopic} setTab={setTab} />}
          {tab === "read" && <ReadingView state={state} dispatch={dispatch} />}
          {tab === "dict" && <DictionaryView state={state} dispatch={dispatch} />}
          {tab === "mistakes" && <MistakesView state={state} dispatch={dispatch} />}
          {tab === "progress" && <ProgressView state={state} weakTopics={weakTopics} />}
        </main>
        <BottomNav tab={tab} setTab={setTab} openMistakes={openMistakes} />
      </div>
    </div>
  );
}
