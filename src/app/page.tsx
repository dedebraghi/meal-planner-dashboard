import currentWeekJson from "@/data/current-week.json";
import inventoryJson from "@/data/inventory.json";
import mealFeedbackJson from "@/data/meal-feedback.json";
import {
  WeeklyPlanData,
  HouseholdInventoryData,
  MealFeedbackData,
} from "@/types/meal-plan";
import { DashboardShell } from "@/components/DashboardShell";

export default function Home() {
  const planData = currentWeekJson as unknown as WeeklyPlanData;
  const inventoryData = inventoryJson as unknown as HouseholdInventoryData;
  const feedbackData = mealFeedbackJson as unknown as MealFeedbackData;

  return (
    <main className="min-h-screen bg-[#FAF9F6] pb-16">
      <DashboardShell
        initialData={planData}
        inventoryData={inventoryData}
        initialFeedback={feedbackData}
      />
    </main>
  );
}
