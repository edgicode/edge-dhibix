package metrics

import (
	"bufio"
	"io"
	"strconv"
	"strings"
	"sync"
	"time"
)

// NetCounters are cumulative counters from /proc/net/dev.
type NetCounters struct {
	RxBytes   uint64 `json:"rx_bytes"`
	RxPackets uint64 `json:"rx_packets"`
	RxErrors  uint64 `json:"rx_errors"`
	TxBytes   uint64 `json:"tx_bytes"`
	TxPackets uint64 `json:"tx_packets"`
	TxErrors  uint64 `json:"tx_errors"`
}

// ParseNetDev parses /proc/net/dev keyed by interface name.
func ParseNetDev(r io.Reader) map[string]NetCounters {
	out := map[string]NetCounters{}
	sc := bufio.NewScanner(r)
	for sc.Scan() {
		line := sc.Text()
		i := strings.IndexByte(line, ':')
		if i < 0 {
			continue // header lines
		}
		name := strings.TrimSpace(line[:i])
		f := strings.Fields(line[i+1:])
		if len(f) < 16 {
			continue
		}
		n := func(k int) uint64 { v, _ := strconv.ParseUint(f[k], 10, 64); return v }
		out[name] = NetCounters{RxBytes: n(0), RxPackets: n(1), RxErrors: n(2), TxBytes: n(8), TxPackets: n(9), TxErrors: n(10)}
	}
	return out
}

// Interface is the reported state of one network interface.
type Interface struct {
	Name      string   `json:"name"`
	Addresses []string `json:"addresses,omitempty"`
	NetCounters
	RxBytesPerSec float64 `json:"rx_bytes_per_sec"`
	TxBytesPerSec float64 `json:"tx_bytes_per_sec"`
}

// Network is the reported network section. Totals exclude loopback.
type Network struct {
	Interfaces    []Interface `json:"interfaces"`
	RxBytesPerSec float64     `json:"rx_bytes_per_sec"`
	TxBytesPerSec float64     `json:"tx_bytes_per_sec"`
	// RateValid is false on the first sample, when there is no baseline yet.
	RateValid bool `json:"rate_valid"`
}

// NetSampler turns cumulative counters into per-second rates.
type NetSampler struct {
	mu   sync.Mutex
	prev map[string]NetCounters
	at   time.Time
}

// Rate computes bytes/sec for one counter. A decreasing counter means the
// interface was reset or the host rebooted; the rate is 0 for that interval.
func Rate(prev, cur uint64, secs float64) float64 {
	if secs <= 0 || cur < prev {
		return 0
	}
	return round2(float64(cur-prev) / secs)
}

// Sample builds the network section from counters read at time now.
func (s *NetSampler) Sample(cur map[string]NetCounters, addrs map[string][]string, now time.Time) Network {
	s.mu.Lock()
	defer s.mu.Unlock()
	out := Network{Interfaces: []Interface{}}
	secs := 0.0
	if s.prev != nil {
		secs = now.Sub(s.at).Seconds()
		out.RateValid = secs > 0
	}
	names := make([]string, 0, len(cur))
	for n := range cur {
		names = append(names, n)
	}
	sortStrings(names)
	for _, name := range names {
		c := cur[name]
		it := Interface{Name: name, Addresses: addrs[name], NetCounters: c}
		if p, ok := s.prev[name]; ok && out.RateValid {
			it.RxBytesPerSec = Rate(p.RxBytes, c.RxBytes, secs)
			it.TxBytesPerSec = Rate(p.TxBytes, c.TxBytes, secs)
		}
		if name != "lo" {
			out.RxBytesPerSec += it.RxBytesPerSec
			out.TxBytesPerSec += it.TxBytesPerSec
		}
		out.Interfaces = append(out.Interfaces, it)
	}
	out.RxBytesPerSec, out.TxBytesPerSec = round2(out.RxBytesPerSec), round2(out.TxBytesPerSec)
	s.prev, s.at = cur, now
	return out
}
