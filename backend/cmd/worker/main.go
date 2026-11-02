package main

import (
	"log"
	"os"
	"time"
)

func main() {
	log.Println("server-admin worker started")
	ticker := time.NewTicker(30 * time.Second)
	defer ticker.Stop()
	for range ticker.C {
		// TODO: evaluate stale-agent thresholds, alert rules, retention and backup jobs.
		log.Println("worker heartbeat", os.Getenv("APP_ENV"))
	}
}
