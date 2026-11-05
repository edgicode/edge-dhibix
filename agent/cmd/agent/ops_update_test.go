package main

import (
	"strings"
	"testing"
)

func TestAgentUpdateRegistered(t *testing.T) {
	if handlers["agent.update"] == nil {
		t.Fatal("agent.update handler not registered")
	}
}

func TestValidateAgentUpdateParams(t *testing.T) {
	sum := strings.Repeat("A", 64)
	p, err := validateAgentUpdateParams(agentUpdateParams{Version: "v0.5.2", Asset: "edgicode-agent-linux-amd64", SHA256: sum})
	if err != nil || p.SHA256 != strings.Repeat("a", 64) {
		t.Fatalf("valid params rejected: %v", err)
	}
	bad := []agentUpdateParams{
		{Version: "latest", Asset: "edgicode-agent-linux-amd64", SHA256: sum},
		{Version: "v0.5.2", Asset: "/bin/sh", SHA256: sum},
		{Version: "v0.5.2", Asset: "edgicode-agent-linux-arm64", SHA256: "abc"},
		{Version: "v0.5.2;rm", Asset: "edgicode-agent-linux-arm64", SHA256: sum},
	}
	for _, b := range bad {
		if _, err := validateAgentUpdateParams(b); err == nil {
			t.Errorf("accepted invalid params %+v", b)
		}
	}
}
