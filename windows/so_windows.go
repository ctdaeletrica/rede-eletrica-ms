package main

import (
	"os/exec"
	"syscall"
	"unsafe"
)

func aviso(s string) {
	t, _ := syscall.UTF16PtrFromString(s)
	c, _ := syscall.UTF16PtrFromString("Rede elétrica MS")
	syscall.NewLazyDLL("user32.dll").NewProc("MessageBoxW").Call(0, uintptr(unsafe.Pointer(t)), uintptr(unsafe.Pointer(c)), 0x40)
}

func navegadorPadrao(u string) error {
	return exec.Command("rundll32", "url.dll,FileProtocolHandler", u).Start()
}
