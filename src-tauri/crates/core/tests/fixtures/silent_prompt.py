"""Private Secret Service fixture. A locked entry never answers the unlock prompt."""
import os
import subprocess
import sys

import dbus
import dbus.service
from dbus.mainloop.glib import DBusGMainLoop
from gi.repository import GLib

SERVICE = 'org.freedesktop.Secret.Service'
ROOT = '/org/freedesktop/secrets'


class LockedService(dbus.service.Object):
    prompted = False

    @dbus.service.method(SERVICE, in_signature='sv', out_signature='vo')
    def OpenSession(self, algorithm, public):
        # Exercise session setup only. No secret is sent before unlock.
        return public, ROOT + '/session/test'

    @dbus.service.method(SERVICE, in_signature='a{ss}', out_signature='aoao')
    def SearchItems(self, attrs):
        return [], [ROOT + '/collection/login/fixture']

    @dbus.service.method('org.freedesktop.DBus.Properties', in_signature='ss', out_signature='v')
    def Get(self, interface, name):
        assert name == 'Locked'
        return dbus.Boolean(True)

    @dbus.service.method(SERVICE, in_signature='ao', out_signature='aoo')
    def Unlock(self, paths):
        return [], ROOT + '/prompt/test'

    @dbus.service.method('org.freedesktop.Secret.Prompt', in_signature='s', out_signature='')
    def Prompt(self, window):
        self.prompted = True


DBusGMainLoop(set_as_default=True)
bus = dbus.SessionBus()
name = dbus.service.BusName('org.freedesktop.secrets', bus, do_not_queue=True)
service = LockedService(bus, ROOT)
item = LockedService(bus, ROOT + '/collection/login/fixture')
prompt = LockedService(bus, ROOT + '/prompt/test')
loop = GLib.MainLoop()
with subprocess.Popen(sys.argv[1:], env={**os.environ, 'ZB_TEST_SILENT_PROMPT': '1'}) as test:
    def check():
        if test.poll() is None:
            return True
        loop.quit()
        return False

    GLib.timeout_add(100, check)
    GLib.timeout_add_seconds(25, test.kill)
    loop.run()
    assert prompt.prompted
    sys.exit(test.returncode)
