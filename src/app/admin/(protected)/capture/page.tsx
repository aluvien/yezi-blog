import AdminPageHeader from "@/components/admin/AdminPageHeader";
import CaptureForm from "./CaptureForm";
import styles from "./capture.module.css";

export default function CapturePage() {
  return (
    <div className={`admin-library-tools ${styles.page}`}>
      <AdminPageHeader title="快捷收藏" backHref="/admin/references" backLabel="返回收藏" />
      <CaptureForm />
    </div>
  );
}
