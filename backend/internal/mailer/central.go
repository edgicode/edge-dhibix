// Package mailer also delivers Edge Dhibix transactional and agent alert
// emails through Edgicode's centralized messaging API
// (POST /api/v1/messaging/email/send).
package mailer

import (
	"bytes"
	"context"
	"encoding/json"
	"errors"
	"fmt"
	"html"
	"io"
	"net/http"
	"os"
	"strings"
	"time"
)

const (
	// WelcomeSenderName is the inbox sender name for Edge Dhibix welcome emails.
	WelcomeSenderName = "Edge Dhibix"
	// AgentSenderName is the inbox sender name for Dhibix server-offline emails.
	AgentSenderName = "Dhibix Agent"
)

// CentralClient sends emails through Edgicode Central's messaging API.
type CentralClient struct {
	BaseURL     string
	APIKey      string
	FrontendURL string
	HTTP        *http.Client
}

// CentralFromEnv builds a CentralClient from environment variables.
func CentralFromEnv() *CentralClient {
	base := strings.TrimRight(strings.TrimSpace(os.Getenv("CENTRAL_SERVER_URL")), "/")
	if base == "" {
		base = strings.TrimRight(strings.TrimSpace(os.Getenv("EDGICODE_SERVER_URL")), "/")
	}
	if base == "" {
		base = "https://server.edgicode.com"
	}
	fe := strings.TrimRight(strings.TrimSpace(os.Getenv("DHIBIX_FRONTEND_URL")), "/")
	if fe == "" {
		fe = strings.TrimRight(strings.TrimSpace(os.Getenv("FRONTEND_URL")), "/")
	}
	if fe == "" {
		fe = "https://dhibix.edgicode.com"
	}
	return &CentralClient{
		BaseURL:     base,
		APIKey:      strings.TrimSpace(os.Getenv("EMAIL_API_KEY")),
		FrontendURL: fe,
		HTTP:        &http.Client{Timeout: 10 * time.Second},
	}
}

// Enabled reports whether EMAIL_API_KEY is configured for central email delivery.
func (c *CentralClient) Enabled() bool {
	return c != nil && c.APIKey != ""
}

type centralSendPayload struct {
	To       string `json:"to"`
	Subject  string `json:"subject"`
	Text     string `json:"text,omitempty"`
	HTML     string `json:"html,omitempty"`
	FromName string `json:"fromName,omitempty"`
}

// Send posts a single email through Edgicode Central with a custom sender name.
func (c *CentralClient) Send(ctx context.Context, fromName, to, subject, text, htmlBody, idempotencyKey string) error {
	if !c.Enabled() {
		return errors.New("central email client is not configured (EMAIL_API_KEY missing)")
	}
	to = strings.TrimSpace(to)
	if to == "" {
		return errors.New("recipient email is required")
	}
	body, err := json.Marshal(centralSendPayload{
		To:       to,
		Subject:  subject,
		Text:     text,
		HTML:     htmlBody,
		FromName: fromName,
	})
	if err != nil {
		return err
	}
	req, err := http.NewRequestWithContext(ctx, http.MethodPost, c.BaseURL+"/api/v1/messaging/email/send", bytes.NewReader(body))
	if err != nil {
		return err
	}
	req.Header.Set("Content-Type", "application/json")
	req.Header.Set("Accept", "application/json")
	req.Header.Set("X-API-Key", c.APIKey)
	if key := strings.TrimSpace(idempotencyKey); key != "" {
		req.Header.Set("Idempotency-Key", key)
	}
	cl := c.HTTP
	if cl == nil {
		cl = &http.Client{Timeout: 10 * time.Second}
	}
	resp, err := cl.Do(req)
	if err != nil {
		return err
	}
	defer resp.Body.Close()
	if resp.StatusCode >= 300 {
		raw, _ := io.ReadAll(io.LimitReader(resp.Body, 512))
		return fmt.Errorf("central email send HTTP %d: %s", resp.StatusCode, strings.TrimSpace(string(raw)))
	}
	return nil
}

// SendWelcome emails a newly onboarded user with sender name "Edge Dhibix".
func (c *CentralClient) SendWelcome(ctx context.Context, to, displayName, idempotencyKey string) error {
	name := strings.TrimSpace(displayName)
	if name == "" {
		name = "there"
	}
	dashURL := c.FrontendURL
	subject := "Welcome to Edge Dhibix"
	text := fmt.Sprintf(
		"Hi %s,\n\nWelcome to Edge Dhibix — your workspace for server monitoring, uptime alerts, backups, and terminal access.\n\nOpen your dashboard to enroll your first server:\n%s\n\n— The Edge Dhibix Team\nEdgicode · Wakiso, Uganda\nPhone: +256779818381\n",
		name,
		dashURL,
	)
	htmlBody := renderOrangeEmail(
		WelcomeSenderName,
		"Welcome to Edge Dhibix",
		fmt.Sprintf("Welcome, %s!", html.EscapeString(name)),
		`<p style="margin:0 0 16px;font-size:15px;line-height:1.6;color:#3d2f24;">Your Edge Dhibix account is ready. Enroll your servers to monitor live telemetry, configure backups, and receive instant offline alerts.</p>`,
		"Open Dashboard",
		dashURL,
		WelcomeSenderName,
		"Enroll your first server with a one-time agent token to start streaming metrics.",
	)
	return c.Send(ctx, WelcomeSenderName, to, subject, text, htmlBody, idempotencyKey)
}

// SendServerOffline emails an operator when a server agent stops sending heartbeats.
// The inbox sender name is "Dhibix Agent".
func (c *CentralClient) SendServerOffline(ctx context.Context, to, serverName, serverID, message, idempotencyKey string) error {
	name := strings.TrimSpace(serverName)
	if name == "" {
		name = "Server"
	}
	detail := strings.TrimSpace(message)
	if detail == "" {
		detail = fmt.Sprintf("The Dhibix Agent on %s stopped responding and the server is now offline.", name)
	}
	serverURL := c.FrontendURL
	if id := strings.TrimSpace(serverID); id != "" {
		serverURL = fmt.Sprintf("%s/servers/%s", c.FrontendURL, id)
	}
	subject := fmt.Sprintf("Server Offline: %s", name)
	text := fmt.Sprintf(
		"[CRITICAL] Server Offline: %s\n\n%s\n\nInspect this server in Edge Dhibix:\n%s\n\n— Dhibix Agent\nEdgicode · Wakiso, Uganda\nPhone: +256779818381\n",
		name,
		detail,
		serverURL,
	)
	bodyHTML := fmt.Sprintf(
		`<div style="display:inline-block;padding:4px 10px;border-radius:6px;background:#fff0e6;border:1px solid #fc6c00;color:#b84300;font-size:11px;font-weight:700;letter-spacing:0.08em;text-transform:uppercase;margin-bottom:16px;">Critical · Server Offline</div>
<p style="margin:0 0 14px;font-size:15px;line-height:1.6;color:#3d2f24;">%s</p>
<table role="presentation" width="100%%" cellspacing="0" cellpadding="0" style="background:#fff7f0;border:1px solid #f5e2d3;border-radius:10px;margin:16px 0;">
  <tr>
    <td style="padding:14px 16px;font-size:13px;color:#5b4534;">
      <strong style="color:#120c07;">Server:</strong> %s
    </td>
  </tr>
</table>`,
		html.EscapeString(detail),
		html.EscapeString(name),
	)
	htmlBody := renderOrangeEmail(
		AgentSenderName,
		subject,
		fmt.Sprintf("%s is offline", html.EscapeString(name)),
		bodyHTML,
		"View Server",
		serverURL,
		AgentSenderName,
		"You received this alert because the agent heartbeat stopped reporting.",
	)
	return c.Send(ctx, AgentSenderName, to, subject, text, htmlBody, idempotencyKey)
}

func renderOrangeEmail(brandTitle, docTitle, heading, innerHTML, ctaLabel, ctaURL, footerSender, note string) string {
	return fmt.Sprintf(`<!doctype html>
<html lang="en">
<head>
<meta charset="utf-8" />
<meta name="viewport" content="width=device-width,initial-scale=1" />
<title>%s</title>
</head>
<body style="margin:0;padding:0;background:#0b0704;font-family:-apple-system,BlinkMacSystemFont,'Segoe UI',Roboto,Helvetica,Arial,sans-serif;color:#1f160f;">
  <table role="presentation" width="100%%" cellspacing="0" cellpadding="0" style="background:#0b0704;padding:32px 16px;">
    <tr>
      <td align="center">
        <table role="presentation" width="100%%" cellspacing="0" cellpadding="0" style="max-width:560px;background:#ffffff;border-radius:16px;overflow:hidden;border:1px solid #f0dfd1;">
          <tr>
            <td style="background:#120c07;padding:28px 32px;border-bottom:3px solid #fc6c00;">
              <div style="font-size:12px;letter-spacing:0.14em;text-transform:uppercase;color:#fca400;font-weight:700;">Edgicode</div>
              <div style="font-size:24px;font-weight:700;color:#ffffff;margin-top:6px;">%s</div>
            </td>
          </tr>
          <tr>
            <td style="padding:32px;">
              <h1 style="margin:0 0 14px;font-size:22px;line-height:1.3;color:#120c07;">%s</h1>
              %s
              <table role="presentation" cellspacing="0" cellpadding="0" style="margin:24px 0;">
                <tr>
                  <td style="border-radius:10px;background:#fc6c00;">
                    <a href="%s" style="display:inline-block;padding:13px 24px;font-size:14px;font-weight:700;color:#ffffff;text-decoration:none;border-radius:10px;">%s</a>
                  </td>
                </tr>
              </table>
              <p style="margin:20px 0 0;font-size:13px;line-height:1.6;color:#6e5a4a;">%s</p>
            </td>
          </tr>
          <tr>
            <td style="background:#fff7f0;padding:18px 32px;border-top:1px solid #f5e2d3;font-size:12px;line-height:1.5;color:#7a624f;">
              Sent by <strong style="color:#fc6c00;">%s</strong> · Edgicode, P.O.Box 121122, Wakiso, Uganda · Phone: +256779818381
            </td>
          </tr>
        </table>
      </td>
    </tr>
  </table>
</body>
</html>`,
		html.EscapeString(docTitle),
		html.EscapeString(brandTitle),
		heading,
		innerHTML,
		html.EscapeString(ctaURL),
		html.EscapeString(ctaLabel),
		html.EscapeString(note),
		html.EscapeString(footerSender),
	)
}
