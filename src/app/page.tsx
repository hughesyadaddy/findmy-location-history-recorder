import { TrackerApp } from "@/components/TrackerApp";
import { ServiceWorkerRegister } from "@/components/ServiceWorkerRegister";

export default function Home() {
  return (
    <>
      <TrackerApp />
      <ServiceWorkerRegister />
    </>
  );
}