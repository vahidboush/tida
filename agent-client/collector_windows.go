//go:build windows

package main

import (
	"fmt"
	"os"
	"strings"
	"time"

	"github.com/StackExchange/wmi"
)

// wmiCollector collects hardware inventory via WMI (Windows only).
type wmiCollector struct{}

// NewCollector returns the platform collector.
func NewCollector() Collector { return &wmiCollector{} }

const gb = uint64(1024 * 1024 * 1024)

func bytesToGB(b uint64) uint64 { return b / gb }

// query is a small helper: one WMI class, errors are returned to the
// caller so a single sick class never kills the whole inventory.
func query[T any](class string, dst *[]T) error {
	return wmi.Query("SELECT * FROM "+class, dst)
}

// --- WMI row structs (field names map to WMI properties) ---

type win32ComputerSystem struct {
	Manufacturer              string
	Model                     string
	Name                      string
	TotalPhysicalMemory       uint64
	UserName                  string
	NumberOfProcessors        uint32
	NumberOfLogicalProcessors uint32
}

type win32Processor struct {
	Name                      string
	NumberOfCores             uint32
	NumberOfLogicalProcessors uint32
	MaxClockSpeed             uint32
}

type win32PhysicalMemory struct {
	DeviceLocator string
	Capacity      uint64
	Speed         uint32
	Manufacturer  string
	PartNumber    string
}

type win32DiskDrive struct {
	Model       string
	Size        uint64
	MediaType   string
	InterfaceType string
	SerialNumber string
}

type win32LogicalDisk struct {
	DeviceID   string
	DriveType  uint32 // 3 = local disk
	Size       uint64
	FreeSpace  uint64
	FileSystem string
}

type win32BaseBoard struct {
	Manufacturer string
	Product      string
	SerialNumber string
}

type win32BIOS struct {
	Manufacturer     string
	SMBIOSBIOSVersion string
	SerialNumber     string
}

type win32OperatingSystem struct {
	Caption        string
	Version        string
	BuildNumber    string
	OSArchitecture string
	LastBootUpTime time.Time
}

type win32VideoController struct {
	Name          string
	DriverVersion string
	AdapterRAM    uint32
}

type win32NetworkAdapterConfig struct {
	Description string
	MACAddress  string
	IPAddress   []string
	DHCPEnabled bool
	IPEnabled   bool
}

func (c *wmiCollector) Collect() (*Inventory, error) {
	inv := &Inventory{
		AgentVersion: Version,
		CollectedAt:  time.Now().UTC(),
	}
	// --- hostname (primary match key) ---
	host, err := os.Hostname()
	if err != nil || strings.TrimSpace(host) == "" {
		return nil, fmt.Errorf("خواندن hostname ناموفق بود: %w", err)
	}
	inv.Hostname, _ = ValidateHostname(host) // normalised; mismatch only warns (see main)

	// --- Win32_ComputerSystem ---
	var systems []win32ComputerSystem
	if err := query("Win32_ComputerSystem", &systems); err != nil {
		return nil, fmt.Errorf("WMI Win32_ComputerSystem: %w", err)
	}
	if len(systems) > 0 {
		s := systems[0]
		inv.Computer = ComputerInfo{
			Manufacturer: strings.TrimSpace(s.Manufacturer),
			Model:        strings.TrimSpace(s.Model),
			TotalRAMGB:   bytesToGB(s.TotalPhysicalMemory),
		}
		inv.LoggedUser = strings.TrimSpace(s.UserName)
		// National-ID link: the client only reports the Windows logon
		// name. Whether that name IS the national ID (10 digits) is a
		// format hint for the server-side mapping; the client never
		// reads a national ID from anywhere.
		inv.LoggedUserIsNationalID = LooksLikeNationalID(inv.LoggedUser)
	}

	// --- Win32_OperatingSystem ---
	var oss []win32OperatingSystem
	if err := query("Win32_OperatingSystem", &oss); err == nil && len(oss) > 0 {
		o := oss[0]
		inv.OS = OSInfo{
			Caption: strings.TrimSpace(o.Caption),
			Version: strings.TrimSpace(o.Version),
			Build:   strings.TrimSpace(o.BuildNumber),
			Arch:    strings.TrimSpace(o.OSArchitecture),
		}
		if !o.LastBootUpTime.IsZero() {
			inv.OS.LastBoot = o.LastBootUpTime.UTC().Format(time.RFC3339)
		}
	}

	// --- Win32_Processor ---
	var cpus []win32Processor
	if err := query("Win32_Processor", &cpus); err == nil {
		for _, p := range cpus {
			inv.CPUs = append(inv.CPUs, CPUInfo{
				Name:        strings.TrimSpace(p.Name),
				Cores:       p.NumberOfCores,
				Threads:     p.NumberOfLogicalProcessors,
				MaxClockMHz: p.MaxClockSpeed,
			})
		}
	}

	// --- Win32_PhysicalMemory ---
	var mems []win32PhysicalMemory
	if err := query("Win32_PhysicalMemory", &mems); err == nil {
		for _, m := range mems {
			inv.Memory = append(inv.Memory, MemoryModule{
				Slot:         strings.TrimSpace(m.DeviceLocator),
				CapacityGB:   bytesToGB(m.Capacity),
				SpeedMHz:     m.Speed,
				Manufacturer: strings.TrimSpace(m.Manufacturer),
				PartNumber:   strings.TrimSpace(m.PartNumber),
			})
		}
	}

	// --- Win32_DiskDrive + Win32_LogicalDisk (partitions) ---
	var disks []win32DiskDrive
	if err := query("Win32_DiskDrive", &disks); err == nil {
		var logicals []win32LogicalDisk
		partByLetter := map[string]Partition{}
		if err := query("Win32_LogicalDisk", &logicals); err == nil {
			for _, l := range logicals {
				if l.DriveType != 3 { // local disks only
					continue
				}
				partByLetter[strings.ToUpper(l.DeviceID)] = Partition{
					Letter:     strings.ToUpper(l.DeviceID),
					SizeGB:     bytesToGB(l.Size),
					FreeGB:     bytesToGB(l.FreeSpace),
					FileSystem: strings.TrimSpace(l.FileSystem),
				}
			}
		}
		// NOTE: mapping physical disk -> partitions needs
		// Win32_DiskDriveToDiskPartition association; in v0.1 we attach
		// all local partitions to the first disk and list the rest
		// separately would be wrong, so we attach the partition list
		// to every disk entry is also wrong — instead we put partitions
		// only on the first disk and leave the others partition-less.
		// The server stores partitions per disk; a precise mapping is
		// a phase-2 improvement (association query).
		for i, d := range disks {
			di := DiskInfo{
				Model:     strings.TrimSpace(d.Model),
				SizeGB:    bytesToGB(d.Size),
				MediaType: strings.TrimSpace(d.MediaType),
				Interface: strings.TrimSpace(d.InterfaceType),
				Serial:    strings.TrimSpace(d.SerialNumber),
			}
			if i == 0 {
				for _, p := range partByLetter {
					di.Partitions = append(di.Partitions, p)
				}
			}
			inv.Disks = append(inv.Disks, di)
		}
	}

	// --- Win32_BaseBoard ---
	var boards []win32BaseBoard
	if err := query("Win32_BaseBoard", &boards); err == nil && len(boards) > 0 {
		b := boards[0]
		inv.Baseboard = BaseboardInfo{
			Manufacturer: strings.TrimSpace(b.Manufacturer),
			Product:      strings.TrimSpace(b.Product),
			Serial:       strings.TrimSpace(b.SerialNumber),
		}
	}

	// --- Win32_BIOS (serial = secondary match key) ---
	var bioses []win32BIOS
	if err := query("Win32_BIOS", &bioses); err == nil && len(bioses) > 0 {
		b := bioses[0]
		inv.BIOS = BIOSInfo{
			Manufacturer: strings.TrimSpace(b.Manufacturer),
			Version:      strings.TrimSpace(b.SMBIOSBIOSVersion),
			Serial:       strings.TrimSpace(b.SerialNumber),
		}
		inv.Serial = inv.BIOS.Serial
	}

	// --- Win32_VideoController ---
	var gpus []win32VideoController
	if err := query("Win32_VideoController", &gpus); err == nil {
		for _, g := range gpus {
			inv.GPUs = append(inv.GPUs, GPUInfo{
				Name:          strings.TrimSpace(g.Name),
				DriverVersion: strings.TrimSpace(g.DriverVersion),
				RAMGB:         bytesToGB(uint64(g.AdapterRAM)),
			})
		}
	}

	// --- Win32_NetworkAdapterConfiguration (IPEnabled only) ---
	var nics []win32NetworkAdapterConfig
	if err := query("Win32_NetworkAdapterConfiguration", &nics); err == nil {
		for _, n := range nics {
			if !n.IPEnabled {
				continue
			}
			inv.Network = append(inv.Network, NetworkAdapter{
				Description: strings.TrimSpace(n.Description),
				MAC:         strings.TrimSpace(n.MACAddress),
				IPs:         n.IPAddress,
				DHCPEnabled: n.DHCPEnabled,
			})
		}
	}

	// OU: not trivially readable from the local machine without ADSI/RSAT.
	// Left empty in v0.1; the server can infer the zone from the IP range
	// or the supervisor can set it in the app. (Phase 2: ADSI lookup.)
	inv.OU = ""

	return inv, nil
}
