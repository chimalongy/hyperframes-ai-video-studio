import "./globals.css";

export const metadata = {
  title: "FrameForge — AI Video Studio",
  description: "Generate code-driven motion graphics videos with Gemini and HyperFrames."
};

export default function RootLayout({ children }) {
  return (
    <html lang="en">
      <body>{children}</body>
    </html>
  );
}