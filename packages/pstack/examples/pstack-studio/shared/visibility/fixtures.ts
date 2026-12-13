export const sampleTime = Date.UTC(2026, 11, 13, 12, 6);
export const sampleWork = [
  ["Поиск по истории", "Проверяем восстановление после перезапуска.", "Выполняется"],
  ["Экспорт отчётов", "Изменение затронет два внешних клиента.", "Ждёт решения"],
  ["Обновление локального хоста", "Сборка готова. Проверяем миграцию на копии базы.", "Выполняется"],
  [
    "Доставка сообщений",
    "Повторная отправка после обрыва связи больше не создаёт дубликат.",
    "Выполняется",
  ],
];
export const sampleQuestion = "Разрешить изменение публичного API?";
export const sampleProject = "Пример / Рабочая область";
export const sampleSession = "demo-session";
export function previewSession(action: string) {
  if (action === "session.message.target")
    return { source: "demo", canMessage: true, messageRev: 1, label: "Тестовая сессия" };
  if (action === "session.message.send")
    return { source: "demo", id: "demo-receipt", status: "accepted" };
  throw Error("Действие недоступно в предпросмотре");
}
