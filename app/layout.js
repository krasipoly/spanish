import "./globals.css";

export const metadata = {
  title: "Leer — испанский A2–B1",
  description: "Персональный тренажёр чтения на испанском",
};

export default function RootLayout({ children }) {
  return (
    <html lang="ru">
      <body>{children}</body>
    </html>
  );
}
