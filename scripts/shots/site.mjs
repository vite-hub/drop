import { origin } from "./local.mjs"

export const SITE = "http://acme.localhost:4518"

const PLANS = [
  {
    id: "starter",
    name: "Starter",
    price: "$0.004",
    unit: "per run",
    note: "For side projects and trials.",
    features: ["10,000 runs included", "Email support", "1 workspace"],
  },
  {
    id: "team",
    name: "Team",
    price: "$0.015",
    unit: "per run",
    note: "For teams shipping every day.",
    features: ["Volume discounts from 1M runs", "SSO and audit log", "Unlimited workspaces"],
    featured: true,
  },
  {
    id: "scale",
    name: "Scale",
    price: "Custom",
    unit: "",
    note: "For companies with their own terms.",
    features: ["Dedicated support", "Invoicing and PO", "99.99% uptime SLA"],
  },
]

const page = (script) => `<!doctype html>
<html lang="en">
<head>
<meta charset="utf-8">
<meta name="viewport" content="width=device-width, initial-scale=1">
<title>Pricing · Acme</title>
<style>
  * { box-sizing: border-box; }
  body { margin: 0; font: 15px/1.5 Inter, ui-sans-serif, system-ui, sans-serif; color: #0f172a; background: #f8fafc; }
  header { display: flex; align-items: center; justify-content: space-between; padding: 18px 48px; background: #fff; border-bottom: 1px solid #e2e8f0; }
  .logo { display: flex; align-items: center; gap: 10px; font-weight: 700; font-size: 17px; }
  .logo i { width: 26px; height: 26px; border-radius: 7px; background: linear-gradient(135deg, #6366f1, #22d3ee); }
  nav { display: flex; gap: 28px; color: #475569; }
  nav b { color: #0f172a; font-weight: 600; }
  .cta { padding: 8px 16px; border-radius: 8px; background: #0f172a; color: #fff; font-weight: 600; font-size: 14px; }
  .banner { padding: 8px 48px; background: #fef3c7; color: #92400e; font-size: 13px; }
  .hero { text-align: center; padding: 56px 24px 36px; }
  .hero h1 { margin: 0 0 12px; font-size: 44px; line-height: 1.1; letter-spacing: -0.02em; }
  .hero p { margin: 0 auto; max-width: 560px; color: #475569; font-size: 18px; }
  .end { display: flex; align-items: center; gap: 16px; }
  .toggle { display: inline-flex; padding: 4px; border-radius: 999px; background: #e2e8f0; font-size: 14px; }
  .toggle span { padding: 6px 16px; border-radius: 999px; }
  .toggle .on { background: #fff; font-weight: 600; box-shadow: 0 1px 2px #0f172a1a; }
  .plans { display: grid; grid-template-columns: repeat(3, 1fr); gap: 20px; max-width: 1000px; margin: 0 auto; padding: 0 24px 64px; }
  .plan { position: relative; padding: 28px; border-radius: 16px; background: #fff; border: 1px solid #e2e8f0; }
  .plan.featured { border: 2px solid #6366f1; box-shadow: 0 12px 32px -12px #6366f155; }
  .plan .tag { position: absolute; top: -12px; left: 28px; padding: 2px 10px; border-radius: 999px; background: #6366f1; color: #fff; font-size: 12px; font-weight: 600; }
  .plan h2 { margin: 0; font-size: 18px; }
  .plan .note { margin: 4px 0 18px; color: #64748b; font-size: 14px; }
  .price { font-size: 36px; font-weight: 700; letter-spacing: -0.02em; }
  .price small { font-size: 15px; font-weight: 500; color: #64748b; }
  ul { margin: 18px 0 24px; padding: 0; list-style: none; }
  li { padding: 6px 0 6px 26px; position: relative; color: #334155; font-size: 14px; }
  li::before { content: ""; position: absolute; left: 2px; top: 11px; width: 12px; height: 7px; border-left: 2px solid #6366f1; border-bottom: 2px solid #6366f1; transform: rotate(-45deg); }
  .plan a { display: block; padding: 10px; border-radius: 10px; text-align: center; font-weight: 600; border: 1px solid #cbd5e1; color: #0f172a; text-decoration: none; }
  .plan.featured a { background: #6366f1; border-color: #6366f1; color: #fff; }
</style>
</head>
<body>
<header>
  <div class="logo"><i></i>Acme</div>
  <nav><span>Product</span><b>Pricing</b><span>Docs</span><span>Changelog</span></nav>
  <div class="end"><span class="cta">Start free</span><div class="toggle"><span class="on">Monthly</span><span>Annual · save 15%</span></div></div>
</header>
<div class="banner">Preview of pull request #482: usage-based pricing</div>
<section class="hero">
  <h1>Pay for the runs you use</h1>
  <p>No seats. Every plan bills per run, with volume discounts as you grow.</p>
</section>
<section class="plans">
${PLANS.map(
  (plan) => `  <article id="${plan.id}" class="plan${plan.featured ? " featured" : ""}">
    ${plan.featured ? '<span class="tag">Most popular</span>' : ""}
    <h2>${plan.name}</h2>
    <p class="note">${plan.note}</p>
    <div class="price">${plan.price} <small>${plan.unit}</small></div>
    <ul>${plan.features.map((item) => `<li>${item}</li>`).join("")}</ul>
    <a href="#${plan.id}">${plan.featured ? "Start a trial" : plan.id === "scale" ? "Talk to sales" : "Start free"}</a>
  </article>`,
).join("\n")}
</section>
${script ? `<script src="${origin.origin}/review.js" defer></script>` : ""}
</body>
</html>
`

export function serveSite(context) {
  return context.route(`${SITE}/**`, (route) =>
    route.fulfill({
      contentType: "text/html; charset=utf-8",
      body: page(!new URL(route.request().url()).searchParams.has("bare")),
    }),
  )
}
