//go:build !windows

package main

import (
	"fmt"
	"os/exec"
)

func aviso(s string) { fmt.Println(s) }

func navegadorPadrao(u string) error { return exec.Command("xdg-open", u).Start() }
