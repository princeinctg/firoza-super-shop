import { describe, it, expect, afterEach } from "vitest";
import fs from "fs";
import path from "path";
import { slipHtml, operatorOrderEmail, adminPanelOrderUrl, operatorPanelOrderUrl } from "../src/email";

// King 2026-12-23: order email-e admin panel open button.
const order = {
  orderNumber: "FSS-TEST-123", status: "Pending", paymentMethod: "COD",
  paymentStatus: "Unpaid", total: 500, subtotal: 450, deliveryCharge: 50,
  discount: 0, paidAmount: 0, createdAt: new Date(),
  guestName: "Test Customer", guestPhone: "01712345678",
  address: { area: "Halishahar", details: "House 1", phone: "01712345678" },
  items: [{ name: "Rice", quantity: 1, price: 450 }],
};
afterEach(() => { delete process.env.ADMIN_PANEL_URL; delete process.env.OPERATOR_PANEL_URL; });

describe("King: Open Panel / View Order button in order emails", () => {
  it("admin deep link = Render admin /orders?search=<order>, never localhost", () => {
    expect(adminPanelOrderUrl(order.orderNumber))
      .toBe("https://firoza-super-shop-admin.onrender.com/orders?search=FSS-TEST-123");
    process.env.ADMIN_PANEL_URL = "http://localhost:3001";
    expect(adminPanelOrderUrl(order.orderNumber)).not.toContain("localhost");
    expect(adminPanelOrderUrl(order.orderNumber)).toContain("firoza-super-shop-admin.onrender.com");
  });

  it("operator deep link = Render operator /orders?search=<order>, never localhost", () => {
    expect(operatorPanelOrderUrl(order.orderNumber))
      .toBe("https://firoza-super-shop-operator.onrender.com/orders?search=FSS-TEST-123");
    process.env.OPERATOR_PANEL_URL = "https://127.0.0.1:3002";
    expect(operatorPanelOrderUrl(order.orderNumber)).not.toContain("127.0.0.1");
  });

  it("admin slip html carries a clear button; customer slip does NOT", () => {
    const admin = slipHtml(order, "Admin alert — new order placed", "note",
      { href: adminPanelOrderUrl(order.orderNumber),
        label: "👉 Open Admin Panel / View Order — অ্যাডমিন প্যানেলে অর্ডার খুলুন" });
    expect(admin).toContain("Open Admin Panel / View Order");
    expect(admin).toContain('href="https://firoza-super-shop-admin.onrender.com/orders?search=FSS-TEST-123"');
    expect(admin).not.toContain("localhost");
    const customer = slipHtml(order, "অর্ডার স্লিপ / Order slip", "note");
    expect(customer).not.toContain("Open Admin Panel");
    expect(customer).not.toContain("firoza-super-shop-admin.onrender.com");
  });

  it("operator order email html + text carry the button deep link", () => {
    const { html, text } = operatorOrderEmail(order,
      { kind: "new-order", eventKey: "new-order:test" }, {});
    expect(html).toContain("Open Operator Panel / View Order");
    expect(html).toContain('href="https://firoza-super-shop-operator.onrender.com/orders?search=FSS-TEST-123"');
    expect(text).toContain("Open Operator Panel / View Order: https://firoza-super-shop-operator.onrender.com/orders?search=FSS-TEST-123");
    expect(html + text).not.toContain("localhost");
  });

  it("wiring: emailAdminOrder + operator-call email use the button; panels read ?search=", () => {
    const email = fs.readFileSync(path.join(__dirname, "../src/email.ts"), "utf8");
    const app = fs.readFileSync(path.join(__dirname, "../src/app.ts"), "utf8");
    expect(email).toContain("adminPanelOrderUrl(order.orderNumber)");
    expect(app).toContain("panelButtonHtml(adminPanelOrderUrl(o.orderNumber)");
    for (const panel of ["admin", "operator"]) {
      const page = fs.readFileSync(
        path.join(__dirname, `../../${panel}/src/app/orders/page.tsx`), "utf8");
      expect(page).toContain('new URLSearchParams(window.location.search).get("search")');
    }
  });
});
