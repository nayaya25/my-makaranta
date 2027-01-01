import { EmailModule } from "../src/core/email/email.module";
import { NotificationDispatchModule } from "../src/core/notification-dispatch/notification-dispatch.module";
import { StorageModule } from "../src/core/storage/storage.module";
import { WhatsAppModule } from "../src/core/whatsapp/whatsapp.module";

/** Global modules from AppModule that feature modules rely on without importing. */
export const GLOBAL_MODULES = [EmailModule, StorageModule, WhatsAppModule, NotificationDispatchModule];
