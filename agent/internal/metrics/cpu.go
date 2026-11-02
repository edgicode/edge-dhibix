package metrics

import (
	"bufio"
	"fmt"
	"io"
	"strconv"
	"strings"
	"sync"
	"time"
)

// CPUTimes holds the cumulative jiffy counters of one "cpu" line in /proc/stat.
type CPUTimes struct {
	User, Nice, System, Idle, IOWait, IRQ, SoftIRQ, Steal uint64
}

// Total returns all accounted time. Guest/guest_nice are already included in
// user/nice by the kernel, so they are intentionally not added again.
func (t CPUTimes) Total() uint64 {
	return t.User + t.Nice + t.System + t.Idle + t.IOWait + t.IRQ + t.SoftIRQ + t.Steal
}

// IdleAll is time the CPU did no work: idle plus waiting on I/O.
func (t CPUTimes) IdleAll() uint64 { return t.Idle + t.IOWait }

// CPUStat is one parsed snapshot of /proc/stat.
type CPUStat struct {
	Total CPUTimes
	Cores []CPUTimes
	// BootTime is the "btime" line (seconds since epoch), 0 when absent.
	BootTime int64
}

// ParseProcStat parses /proc/stat content.
func ParseProcStat(r io.Reader) (CPUStat, error) {
	var st CPUStat
	found := false
	sc := bufio.NewScanner(r)
	sc.Buffer(make([]byte, 64*1024), 1024*1024)
	for sc.Scan() {
		f := strings.Fields(sc.Text())
		if len(f) == 0 {
			continue
		}
		switch {
		case f[0] == "cpu":
			t, err := parseCPUFields(f[1:])
			if err != nil {
				return st, err
			}
			st.Total, found = t, true
		case strings.HasPrefix(f[0], "cpu"):
			t, err := parseCPUFields(f[1:])
			if err != nil {
				return st, err
			}
			st.Cores = append(st.Cores, t)
		case f[0] == "btime" && len(f) > 1:
			st.BootTime, _ = strconv.ParseInt(f[1], 10, 64)
		}
	}
	if err := sc.Err(); err != nil {
		return st, err
	}
	if !found {
		return st, fmt.Errorf("/proc/stat: aggregate cpu line not found")
	}
	return st, nil
}

func parseCPUFields(f []string) (CPUTimes, error) {
	if len(f) < 4 {
		return CPUTimes{}, fmt.Errorf("/proc/stat: too few cpu fields")
	}
	v := make([]uint64, 8)
	for i := 0; i < len(v) && i < len(f); i++ {
		n, err := strconv.ParseUint(f[i], 10, 64)
		if err != nil {
			return CPUTimes{}, fmt.Errorf("/proc/stat: %w", err)
		}
		v[i] = n
	}
	return CPUTimes{v[0], v[1], v[2], v[3], v[4], v[5], v[6], v[7]}, nil
}

// Utilization returns the busy percentage between two snapshots.
// ok is false when the counters went backwards (reboot / counter reset) or
// no time elapsed, in which case the caller must take a fresh baseline.
func Utilization(prev, cur CPUTimes) (pct float64, ok bool) {
	pt, ct := prev.Total(), cur.Total()
	pi, ci := prev.IdleAll(), cur.IdleAll()
	if ct <= pt || ci < pi {
		return 0, false
	}
	dt := float64(ct - pt)
	di := float64(ci - pi)
	busy := (dt - di) / dt * 100
	return clampPct(busy), true
}

func clampPct(v float64) float64 {
	if v < 0 {
		return 0
	}
	if v > 100 {
		return 100
	}
	return round2(v)
}

// CPU is the reported CPU section.
type CPU struct {
	UsagePercent float64   `json:"usage_percent"`
	PerCore      []float64 `json:"per_core_percent,omitempty"`
	Cores        int       `json:"cores"`
}

// CPUSampler computes utilization from consecutive /proc/stat samples.
type CPUSampler struct {
	mu     sync.Mutex
	read   func() (CPUStat, error)
	sleep  func(time.Duration)
	prime  time.Duration
	prev   *CPUStat
}

// NewCPUSampler creates a sampler reading through read. prime is the delay
// used to take a second sample when no valid baseline exists, so the first
// report is never a meaningless 0%.
func NewCPUSampler(read func() (CPUStat, error), prime time.Duration) *CPUSampler {
	return &CPUSampler{read: read, sleep: time.Sleep, prime: prime}
}

// Sample returns utilization since the previous call.
func (s *CPUSampler) Sample() (CPU, error) {
	s.mu.Lock()
	defer s.mu.Unlock()
	cur, err := s.read()
	if err != nil {
		return CPU{}, err
	}
	if s.prev != nil {
		if out, ok := cpuFrom(*s.prev, cur); ok {
			s.prev = &cur
			return out, nil
		}
	}
	// No baseline, or counters reset (e.g. after reboot): re-baseline now.
	base := cur
	s.sleep(s.prime)
	cur, err = s.read()
	if err != nil {
		return CPU{}, err
	}
	s.prev = &cur
	out, ok := cpuFrom(base, cur)
	if !ok {
		return CPU{Cores: len(cur.Cores)}, fmt.Errorf("cpu counters did not advance")
	}
	return out, nil
}

func cpuFrom(prev, cur CPUStat) (CPU, bool) {
	pct, ok := Utilization(prev.Total, cur.Total)
	if !ok {
		return CPU{}, false
	}
	out := CPU{UsagePercent: pct, Cores: len(cur.Cores)}
	if len(prev.Cores) == len(cur.Cores) {
		out.PerCore = make([]float64, len(cur.Cores))
		for i := range cur.Cores {
			// An idle core may not advance at all; report 0 for it.
			out.PerCore[i], _ = Utilization(prev.Cores[i], cur.Cores[i])
		}
	}
	return out, true
}
