package main

import (
	"testing"

	"github.com/edgicode/server-admin/backend/internal/store"
)

func TestValidateAlertRulesOrdering(t *testing.T) {
	r := store.DefaultServerAlertRules([16]byte{})
	if err := ValidateAlertRules(r); err != nil {
		t.Fatalf("defaults should validate: %v", err)
	}
	r.CPUWarningPct = 99
	if ValidateAlertRules(r) == nil {
		t.Fatal("warning above critical must fail")
	}
	r = store.DefaultServerAlertRules([16]byte{})
	r.DiskCriticalPct = 101
	if ValidateAlertRules(r) == nil {
		t.Fatal("threshold above 100 must fail")
	}
}

func TestValidateChannel(t *testing.T) {
	ok := store.ServerChannel{Type: "slack", Config: map[string]string{"webhook_url": "https://hooks.slack.com/x"}}
	if err := ValidateChannel(&ok); err != nil {
		t.Fatal(err)
	}
	bad := store.ServerChannel{Type: "email", Config: map[string]string{"emails": "a@b.com, nope"}}
	if ValidateChannel(&bad) == nil {
		t.Fatal("invalid email must fail")
	}
	tg := store.ServerChannel{Type: "telegram", Config: map[string]string{"bot_token": "bad", "chat_id": "123"}}
	if ValidateChannel(&tg) == nil {
		t.Fatal("invalid telegram token must fail")
	}
}
