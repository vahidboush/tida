// Package main implements kb-agent-client: a small Windows agent that collects
// hardware inventory via WMI and POSTs it as JSON to the KB (payegeh-danesh)
// server endpoint POST /api/agents/inventory.
//
// The agent is endpoint-agnostic: server URL and token come from
// agent-config.json next to the exe, never hardcoded.
// It only SENDS data; it never receives commands and opens no inbound port.
package main

import (
	"regexp"
	"strings"
	"time"
)

// Version of this pilot client.
const Version = "0.1.0-pilot"

// hostnamePattern is the organisation's computer-name convention:
// "pc" + exactly four digits (pc0001 .. pc9999). Hostnames are unique in
// the organisation and are the PRIMARY key for matching an inventory
// report to an asset record on the server; the BIOS/system serial is the
// secondary (fallback) key.
var hostnamePattern = regexp.MustCompile(`^pc\d{4}$`)

// ValidateHostname checks the organisation naming convention.
// It returns the normalised (lower-case) hostname and whether it matches.
// A non-matching hostname is NOT fatal: the agent logs a warning and still
// sends the report, so a misnamed PC is visible on the server instead of
// silently disappearing from inventory.
func ValidateHostname(host string) (normalised string, ok bool) {
	normalised = strings.ToLower(strings.TrimSpace(host))
	return normalised, hostnamePattern.MatchString(normalised)
}

// nationalIDPattern matches a bare 10-digit string — the format of an
// Iranian national ID (کد ملی).
var nationalIDPattern = regexp.MustCompile(`^\d{10}$`)

// BareUsername strips a DOMAIN\ prefix (if any) from a Windows logon
// name, e.g. "SHAHRDARI\1389296078" -> "1389296078".
func BareUsername(user string) string {
	user = strings.TrimSpace(user)
	if i := strings.LastIndex(user, `\`); i >= 0 {
		return user[i+1:]
	}
	return user
}

// LooksLikeNationalID reports whether the bare logon name is exactly
// 10 digits. It is a FORMAT hint only: the client never treats the
// username as a national ID and never reads one from anywhere else.
// The server decides the mapping (direct match against user records,
// or a username <-> national-ID mapping table).
func LooksLikeNationalID(user string) bool {
	return nationalIDPattern.MatchString(BareUsername(user))
}

// OSInfo describes the operating system.
type OSInfo struct {
	Caption string `json:"caption"`          // e.g. "Microsoft Windows 11 Pro"
	Version string `json:"version"`          // e.g. "10.0.22631"
	Build   string `json:"build_number"`     // e.g. "22631"
	Arch    string `json:"architecture"`     // e.g. "64-bit"
	LastBoot string `json:"last_boot_up"`    // RFC3339, may be empty
}

// ComputerInfo describes the machine itself.
type ComputerInfo struct {
	Manufacturer string `json:"manufacturer"`
	Model        string `json:"model"`
	TotalRAMGB   uint64 `json:"total_ram_gb"`
}

// CPUInfo describes one physical processor.
type CPUInfo struct {
	Name         string `json:"name"`
	Cores        uint32 `json:"cores"`
	Threads      uint32 `json:"threads"`
	MaxClockMHz  uint32 `json:"max_clock_mhz"`
}

// MemoryModule describes one RAM stick.
type MemoryModule struct {
	Slot         string `json:"slot"`         // DeviceLocator, e.g. "DIMM0"
	CapacityGB   uint64 `json:"capacity_gb"`
	SpeedMHz     uint32 `json:"speed_mhz"`
	Manufacturer string `json:"manufacturer"`
	PartNumber   string `json:"part_number"`
}

// Partition describes one logical disk partition.
type Partition struct {
	Letter    string `json:"letter"`     // e.g. "C:"
	SizeGB    uint64 `json:"size_gb"`
	FreeGB    uint64 `json:"free_gb"`
	FileSystem string `json:"file_system"` // e.g. "NTFS"
}

// DiskInfo describes one physical disk.
type DiskInfo struct {
	Model       string      `json:"model"`
	SizeGB      uint64      `json:"size_gb"`
	MediaType   string      `json:"media_type"` // e.g. "Fixed hard disk media"
	Interface   string      `json:"interface"`  // e.g. "NVMe" / "SATA"
	Serial      string      `json:"serial"`
	Partitions  []Partition `json:"partitions"`
}

// BaseboardInfo describes the motherboard.
type BaseboardInfo struct {
	Manufacturer string `json:"manufacturer"`
	Product      string `json:"product"`
	Serial       string `json:"serial"`
}

// BIOSInfo describes the system BIOS.
type BIOSInfo struct {
	Manufacturer string `json:"manufacturer"`
	Version      string `json:"version"`
	Serial       string `json:"serial"` // system serial number (secondary match key)
}

// GPUInfo describes one video controller.
type GPUInfo struct {
	Name          string `json:"name"`
	DriverVersion string `json:"driver_version"`
	RAMGB         uint64 `json:"ram_gb"`
}

// NetworkAdapter describes one IP-enabled network adapter.
type NetworkAdapter struct {
	Description string   `json:"description"`
	MAC         string   `json:"mac"`
	IPs         []string `json:"ip_addresses"`
	DHCPEnabled bool     `json:"dhcp_enabled"`
}

// Inventory is the full payload POSTed to the server.
// Hostname is the primary match key, Serial (BIOS) the secondary key.
type Inventory struct {
	AgentVersion string           `json:"agent_version"`
	Hostname     string           `json:"hostname"`      // PRIMARY key, pcNNNN
	Serial       string           `json:"serial"`        // secondary key (BIOS serial)
	CollectedAt  time.Time        `json:"collected_at"`  // RFC3339 UTC
	OS           OSInfo           `json:"os"`
	Computer     ComputerInfo     `json:"computer"`
	CPUs         []CPUInfo        `json:"cpus"`
	Memory       []MemoryModule   `json:"memory"`
	Disks        []DiskInfo       `json:"disks"`
	Baseboard    BaseboardInfo    `json:"baseboard"`
	BIOS         BIOSInfo         `json:"bios"`
	GPUs         []GPUInfo        `json:"gpus"`
	Network      []NetworkAdapter `json:"network"`
	LoggedUser   string           `json:"loggedInUser"` // Windows logon name. In this organisation the logon name IS the user's 10-digit national ID (کد ملی) — confirmed by the user, 12 Nov 2026. The client reads it only as the logon name and stores it nowhere else.
	// LoggedUserIsNationalID is true when the bare logon name is exactly
	// 10 digits. This is the validation of the organisation's convention
	// (logon name = national ID): the server matches the user directly
	// by national ID in the app's user records and fills the asset's
	// beneficiary. There is NO username <-> national-ID mapping table.
	// If false, the server simply cannot link this PC's user directly.
	LoggedUserIsNationalID bool `json:"loggedUserIsNationalId"`
	OU           string           `json:"ou"`            // AD OU; empty in v0.1 (phase 2)
}

// Collector gathers an Inventory from the local machine.
// The Windows implementation uses WMI; non-Windows builds use a fake
// collector (build tag) so the send/config/retry logic can be tested here.
type Collector interface {
	Collect() (*Inventory, error)
}
