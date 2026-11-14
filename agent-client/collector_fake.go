//go:build !windows

package main

import (
	"os"
	"time"
)

// fakeCollector returns deterministic, realistic-looking inventory so the
// config / send / retry / jitter logic can be tested on Linux, where
// there is no WMI. It is NEVER compiled into the Windows exe.
type fakeCollector struct{}

// NewCollector returns the platform collector.
func NewCollector() Collector { return &fakeCollector{} }

func (c *fakeCollector) Collect() (*Inventory, error) {
	host, _ := os.Hostname()
	if host == "" {
		host = "pc0001"
	}
	normalised, _ := ValidateHostname(host)
	return &Inventory{
		AgentVersion: Version,
		Hostname:     normalised,
		Serial:       "FAKE-SERIAL-0001",
		CollectedAt:  time.Now().UTC(),
		OS: OSInfo{
			Caption: "Microsoft Windows 11 Pro (fake)",
			Version: "10.0.22631",
			Build:   "22631",
			Arch:    "64-bit",
		},
		Computer: ComputerInfo{
			Manufacturer: "FakeVendor",
			Model:        "FakeBook 14 (test data)",
			TotalRAMGB:   16,
		},
		CPUs: []CPUInfo{
			{Name: "Fake CPU i7-1260P (test data)", Cores: 12, Threads: 16, MaxClockMHz: 4700},
		},
		Memory: []MemoryModule{
			{Slot: "DIMM0", CapacityGB: 8, SpeedMHz: 3200, Manufacturer: "FakeRAM", PartNumber: "F8G3200"},
			{Slot: "DIMM1", CapacityGB: 8, SpeedMHz: 3200, Manufacturer: "FakeRAM", PartNumber: "F8G3200"},
		},
		Disks: []DiskInfo{
			{
				Model:     "Fake NVMe 512GB (test data)",
				SizeGB:    476,
				MediaType: "Fixed hard disk media",
				Interface: "NVMe",
				Serial:    "FAKE-DISK-1",
				Partitions: []Partition{
					{Letter: "C:", SizeGB: 476, FreeGB: 200, FileSystem: "NTFS"},
				},
			},
		},
		Baseboard: BaseboardInfo{Manufacturer: "FakeVendor", Product: "FakeBoard", Serial: "FAKE-BB-1"},
		BIOS:      BIOSInfo{Manufacturer: "FakeVendor", Version: "1.0", Serial: "FAKE-SERIAL-0001"},
		GPUs: []GPUInfo{
			{Name: "Fake UHD Graphics (test data)", DriverVersion: "31.0.101.1", RAMGB: 1},
		},
		Network: []NetworkAdapter{
			{Description: "Fake Ethernet (test data)", MAC: "00:11:22:33:44:55", IPs: []string{"192.168.1.101"}, DHCPEnabled: true},
		},
		LoggedUser: "FAKEDOMAIN\\testuser",
		// Fake user is not a 10-digit national ID.
		LoggedUserIsNationalID: false,
		OU:                     "",
	}, nil
}
